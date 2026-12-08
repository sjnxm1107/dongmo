# 冬墨 · 给云函数开「函数 URL」（腾讯云 SCF）
#
# API 网关 2025-06-30 停服，官方替代是函数 URL。
# 函数 URL 和触发器共用一个接口：CreateTrigger + Type=http + TriggerDesc。
#
# 用法：python tools\scf-url.py
#       python tools\scf-url.py --delete

import argparse
import json
import os
import sys

from tencentcloud.common import credential
from tencentcloud.common.exception.tencent_cloud_sdk_exception import TencentCloudSDKException
from tencentcloud.scf.v20180416 import scf_client
from tencentcloud.scf.v20180416 import models as sm

REGION = 'ap-guangzhou'
FUNC = 'dongmo-sync'
TRIGGER = 'func_url'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--delete', action='store_true')
    args = ap.parse_args()

    sid = os.environ.get('TENCENTCLOUD_SECRET_ID', '')
    skey = os.environ.get('TENCENTCLOUD_SECRET_KEY', '')
    if not sid or not skey:
        print('缺密钥环境变量')
        return 2

    scf = scf_client.ScfClient(credential.Credential(sid, skey), REGION)

    if args.delete:
        try:
            req = sm.DeleteTriggerRequest()
            req.FunctionName = FUNC
            req.TriggerName = TRIGGER
            req.TriggerType = 'http'
            scf.DeleteTrigger(req)
            print('已删触发器')
        except TencentCloudSDKException as e:
            print('删触发器：%s' % e)
        return 0

    # 先看有没有
    try:
        req = sm.ListTriggersRequest()
        req.FunctionName = FUNC
        resp = scf.ListTriggers(req)
        for t in (resp.Triggers or []):
            if t.TriggerName == TRIGGER:
                print('已存在：' + str(getattr(t, 'TriggerDesc', ''))[:200])
                return 0
    except TencentCloudSDKException as e:
        print('查触发器失败：%s' % e)

    desc = {
        'AuthType': 'NONE',
        'NetConfig': {'EnableIntranet': True, 'EnableExtranet': True},
        'CorsConfig': {
            'Enable': True,
            'Origins': ['*'],
            'Headers': ['*'],
            'Methods': ['GET', 'PUT', 'POST', 'OPTIONS'],
            'ExposeHeaders': ['*'],
            'MaxAge': 86400,
            'Credentials': False,
        },
    }

    req = sm.CreateTriggerRequest()
    req.FunctionName = FUNC
    req.TriggerName = TRIGGER
    req.Type = 'http'
    req.TriggerDesc = json.dumps(desc, ensure_ascii=False)
    req.Namespace = 'default'
    req.Enable = 'OPEN'

    try:
        resp = scf.CreateTrigger(req)
    except TencentCloudSDKException as e:
        print('建触发器失败：%s' % e)
        return 1

    url = getattr(resp, 'TriggerUrl', '') or ''
    print('函数 URL：' + url)
    if url:
        print('同步接口：' + url.rstrip('/') + '/')
    return 0


if __name__ == '__main__':
    sys.exit(main())
