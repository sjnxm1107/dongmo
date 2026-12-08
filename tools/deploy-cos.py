# 冬墨 · 发到腾讯云 COS
#
# 把 build\site 整站传进 COS 桶，开静态网站，返回访问地址。
# 密钥从用户环境变量读（TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY），不进仓库。
#
# 用法：
#   python tools\deploy-cos.py                       # 默认桶 dongmo-<APPID>
#   python tools\deploy-cos.py --bucket xxx --region ap-shanghai
#   python tools\deploy-cos.py --site build\site --dry-run

import argparse
import os
import sys
import mimetypes

try:
    from qcloud_cos import CosConfig, CosS3Client
except ImportError:
    print('缺 cos-python-sdk-v5，先 pip install cos-python-sdk-v5')
    sys.exit(2)

TYPE_MAP = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.zip': 'application/zip',
    '.apk': 'application/vnd.android.package-archive',
    '.exe': 'application/octet-stream',
}

# 这几个要实时，别让 CDN/浏览器缓存
NO_CACHE = ('manifest.json', 'manifest.js', 'version.json', 'version.js')


def content_type(path):
    ext = os.path.splitext(path)[1].lower()
    return TYPE_MAP.get(ext) or mimetypes.guess_type(path)[0] or 'application/octet-stream'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--bucket', default='')
    ap.add_argument('--region', default='ap-guangzhou')
    ap.add_argument('--site', default='')
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    site = args.site or os.path.join(root, 'build', 'site')
    if not os.path.isdir(site):
        print('没有站点目录：' + site)
        return 2

    sid = os.environ.get('TENCENTCLOUD_SECRET_ID', '')
    skey = os.environ.get('TENCENTCLOUD_SECRET_KEY', '')
    if not sid or not skey:
        print('缺 TENCENTCLOUD_SECRET_ID / TENCENTCLOUD_SECRET_KEY')
        return 2

    # 桶名要用 APPID 后缀，先查一下
    if not args.bucket:
        from tencentcloud.common import credential
        from tencentcloud.cam.v20190116 import cam_client, models
        cred = credential.Credential(sid, skey)
        resp = cam_client.CamClient(cred, args.region).GetUserAppId(models.GetUserAppIdRequest())
        args.bucket = 'dongmo-' + str(resp.AppId)

    print('桶 %s（%s）' % (args.bucket, args.region))

    config = CosConfig(Region=args.region, SecretId=sid, SecretKey=skey, Scheme='https')
    client = CosS3Client(config)

    # 1. 桶：没有就建，公有读
    try:
        client.head_bucket(Bucket=args.bucket)
        print('  桶已存在')
    except Exception:
        if args.dry_run:
            print('  [dry-run] 会建桶')
        else:
            client.create_bucket(Bucket=args.bucket)
            print('  建桶完成')

    if not args.dry_run:
        try:
            client.put_bucket_acl(Bucket=args.bucket, ACL='public-read')
        except Exception as e:
            print('  设公有读失败：%s' % e)

        # 2. 静态网站（这样默认域名能直接打开 index.html，而不是强制下载）
        try:
            client.put_bucket_website(Bucket=args.bucket, WebsiteConfiguration={
                'IndexDocument': {'Suffix': 'index.html'},
                'ErrorDocument': {'Key': 'index.html'},
            })
            print('  静态网站已开')
        except Exception as e:
            print('  开静态网站失败：%s' % e)

    # 3. 上传
    total = 0
    count = 0
    for dirpath, _, files in os.walk(site):
        for name in files:
            # 腾讯云 COS 默认域名不允许分发 APK（DownloadForbidden），
            # APK 走 GitHub Release，这里跳过，省得传上去也下不了。
            if name.lower().endswith('.apk'):
                continue
            full = os.path.join(dirpath, name)
            key = os.path.relpath(full, site).replace('\\', '/')
            size = os.path.getsize(full)
            total += size
            count += 1
            if args.dry_run:
                print('  [dry-run] %s  %.1f KB' % (key, size / 1024))
                continue
            cache = 'no-store' if os.path.basename(key) in NO_CACHE else 'public, max-age=3600'
            with open(full, 'rb') as f:
                client.put_object(
                    Bucket=args.bucket, Key=key, Body=f,
                    ContentType=content_type(full), CacheControl=cache,
                )

    print('  %s %d 个文件，共 %.1f KB' % ('将上传' if args.dry_run else '已上传', count, total / 1024))

    base = 'https://%s.cos.%s.myqcloud.com' % (args.bucket, args.region)
    web = 'https://%s.cos-website.%s.myqcloud.com' % (args.bucket, args.region)
    print('')
    print('对象地址：' + base)
    print('网站地址：' + web)
    print('版本清单：' + base + '/manifest.json')
    return 0


if __name__ == '__main__':
    sys.exit(main())
