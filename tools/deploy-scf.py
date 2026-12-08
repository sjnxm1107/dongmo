# 冬墨 · 部署同步接口到腾讯云（SCF 云函数 + API 网关）
#
# 做三件事：
#   1. 把 scf\sync\index.js 打成 zip，创建/更新云函数 dongmo-sync
#   2. 建 API 网关服务 dongmo，把 /sync 指到这个函数
#   3. 发布，打印公网地址
#
# 密钥从用户环境变量读，不进仓库。
# 用法：python tools\deploy-scf.py

import base64
import io
import json
import os
import sys
import zipfile

from tencentcloud.common import credential
from tencentcloud.common.exception.tencent_cloud_sdk_exception import TencentCloudSDKException
from tencentcloud.cam.v20190116 import cam_client
from tencentcloud.cam.v20190116 import models as cam_models
from tencentcloud.scf.v20180416 import scf_client
from tencentcloud.scf.v20180416 import models as scf_models
from tencentcloud.apigateway.v20180808 import apigateway_client
from tencentcloud.apigateway.v20180808 import models as apigw_models

FUNC_NAME = 'dongmo-sync'
SERVICE_NAME = 'dongmo'
REGION = 'ap-guangzhou'
ROLE_NAME = 'SCF_QcsRole'


def wait_active(scf, name, timeout=180):
    """等函数从 Creating/Updating 变成 Active；CreateFailed 直接判失败"""
    import time
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            req = scf_models.GetFunctionRequest()
            req.FunctionName = name
            f = scf.GetFunction(req)
            st = getattr(f, 'Status', '')
            if st == 'Active':
                return True
            if st in ('CreateFailed', 'DeleteFailed'):
                return False
        except Exception:
            return False
        time.sleep(3)
    return False


def ensure_role(cred):
    """SCF 建函数要求先有服务角色 SCF_QcsRole，没有就建一个"""
    cam = cam_client.CamClient(cred, REGION)
    try:
        req = cam_models.GetRoleRequest()
        req.RoleName = ROLE_NAME
        cam.GetRole(req)
        return
    except TencentCloudSDKException as e:
        if 'ResourceNotFound' not in str(e) and 'not exist' not in str(e).lower():
            raise

    policy = {
        'version': '2.0',
        'statement': [
            {'action': 'name/sts:AssumeRole', 'effect': 'allow',
             'principal': {'service': ['scf.qcloud.com']}}
        ]
    }
    req = cam_models.CreateRoleRequest()
    req.RoleName = ROLE_NAME
    req.PolicyDocument = json.dumps(policy, ensure_ascii=False)
    req.Description = 'SCF 服务角色（冬墨创建）'
    cam.CreateRole(req)
    print('建了服务角色 ' + ROLE_NAME)


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    src = os.path.join(root, 'scf', 'sync', 'index.js')
    if not os.path.isfile(src):
        print('没有 ' + src)
        return 2

    sid = os.environ.get('TENCENTCLOUD_SECRET_ID', '')
    skey = os.environ.get('TENCENTCLOUD_SECRET_KEY', '')
    bucket = os.environ.get('DONGMO_COS_BUCKET', 'dongmo-1554228611')
    cos_host = os.environ.get('DONGMO_COS_HOST', bucket + '.cos.' + REGION + '.myqcloud.com')
    if not sid or not skey:
        print('缺 TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY')
        return 2

    cred = credential.Credential(sid, skey)

    # ---- 打包 ----
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.write(src, 'index.js')
    code_b64 = base64.b64encode(buf.getvalue()).decode()
    print('函数包 %.1f KB' % (len(buf.getvalue()) / 1024))

    env_vars = [
        {'Key': 'BUCKET', 'Value': bucket},
        {'Key': 'COS_HOST', 'Value': cos_host},
        {'Key': 'SECRET_ID', 'Value': sid},
        {'Key': 'SECRET_KEY', 'Value': skey},
    ]

    scf = scf_client.ScfClient(cred, REGION)
    ensure_role(cred)

    # ---- 建/更新函数 ----
    exists = True
    try:
        req = scf_models.GetFunctionRequest()
        req.FunctionName = FUNC_NAME
        scf.GetFunction(req)
    except TencentCloudSDKException as e:
        if 'ResourceNotFound' in str(e) or 'not exist' in str(e).lower():
            exists = False
        else:
            raise

    if exists:
        if not wait_active(scf, FUNC_NAME):
            # 上一次创建失败留下的残骸，删掉重建
            print('函数状态不对，删掉重建')
            try:
                req = scf_models.DeleteFunctionRequest()
                req.FunctionName = FUNC_NAME
                scf.DeleteFunction(req)
            except TencentCloudSDKException:
                pass
            import time
            time.sleep(5)
            exists = False

    if exists:
        print('函数已存在，更新代码和配置')
        req = scf_models.UpdateFunctionCodeRequest()
        req.FunctionName = FUNC_NAME
        req.Handler = 'index.main_handler'
        req.ZipFile = code_b64
        scf.UpdateFunctionCode(req)
        wait_active(scf, FUNC_NAME)   # 改完代码要等它回到 Active 再改配置

        req = scf_models.UpdateFunctionConfigurationRequest()
        req.FunctionName = FUNC_NAME
        req.Timeout = 10
        req.MemorySize = 128
        req.Environment = {'Variables': env_vars}
        scf.UpdateFunctionConfiguration(req)
        wait_active(scf, FUNC_NAME)
    else:
        print('创建函数')
        req = scf_models.CreateFunctionRequest()
        req.FunctionName = FUNC_NAME
        req.Runtime = 'Nodejs18.15'
        req.Handler = 'index.main_handler'
        req.Code = {'ZipFile': code_b64}
        req.MemorySize = 128
        req.Timeout = 10
        req.Role = ROLE_NAME
        req.Environment = {'Variables': env_vars}
        scf.CreateFunction(req)
        if not wait_active(scf, FUNC_NAME):
            print('函数没进入 Active，去控制台看下 dongmo-sync 的报错')
            return 1

    print('函数就绪：' + FUNC_NAME)

    # ---- API 网关 ----
    apigw = apigateway_client.ApigatewayClient(cred, REGION)

    service_id = None
    try:
        req = apigw_models.DescribeServicesStatusRequest()
        req.Limit = 100
        resp = apigw.DescribeServicesStatus(req)
        res = getattr(resp, 'Result', resp)
        items = getattr(res, 'ServiceSet', None) or getattr(res, 'ServiceStatusSet', None) or []
        for it in items:
            if getattr(it, 'ServiceName', '') == SERVICE_NAME:
                service_id = it.ServiceId
                break
    except TencentCloudSDKException as e:
        print('查服务失败（继续新建）：%s' % e)

    if service_id:
        print('API 网关服务已存在：' + service_id)
    else:
        req = apigw_models.CreateServiceRequest()
        req.ServiceName = SERVICE_NAME
        req.Protocol = 'http&https'
        req.ServiceDesc = '冬墨云同步'
        req.NetTypes = ['OUTER']
        resp = apigw.CreateService(req)
        service_id = resp.ServiceId
        print('建了 API 网关服务：' + service_id)

    # 找 /sync 这个 API
    api_id = None
    try:
        req = apigw_models.DescribeApisStatusRequest()
        req.ServiceId = service_id
        req.Limit = 100
        resp = apigw.DescribeApisStatus(req)
        res = getattr(resp, 'Result', resp)
        items = getattr(res, 'ApiStatusSet', None) or getattr(res, 'ApiSet', None) or []
        for it in items:
            if getattr(it, 'Path', '') == '/sync':
                api_id = it.ApiId
                break
    except TencentCloudSDKException as e:
        print('查 API 失败：%s' % e)

    if api_id:
        print('API 已存在：' + api_id)
    else:
        req = apigw_models.CreateApiRequest()
        req.ServiceId = service_id
        req.ApiName = 'sync'
        req.ApiDesc = '冬墨云同步'
        req.AuthType = 'NONE'
        req.RequestConfig = {'Path': '/sync', 'Method': 'ANY'}
        req.ServiceType = 'SCF'
        req.ServiceScfFunctionName = FUNC_NAME
        req.ServiceScfFunctionNamespace = 'default'
        req.ServiceScfFunctionQualifier = '$LATEST'
        req.ServiceScfIsIntegratedResponse = True
        resp = apigw.CreateApi(req)
        api_id = resp.ApiId
        print('建了 API：' + api_id)

    # 发布
    req = apigw_models.ReleaseServiceRequest()
    req.ServiceId = service_id
    req.EnvironmentName = 'release'
    req.ReleaseDesc = 'dongmo sync'
    apigw.ReleaseService(req)
    print('已发布到 release')

    # 拿域名
    req = apigw_models.DescribeServiceRequest()
    req.ServiceId = service_id
    resp = apigw.DescribeService(req)
    host = resp.OuterSubDomain
    url = 'https://%s/release/sync' % host
    print('')
    print('同步接口：' + url)
    print('（前端 sync.js 的 ENDPOINT 填这个）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
