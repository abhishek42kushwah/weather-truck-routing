import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
os.environ['DJANGO_SETTINGS_MODULE']='config.settings'
os.environ.setdefault('DJANGO_DEBUG','false')
if not os.environ.get('DJANGO_SECRET_KEY'): os.environ['DJANGO_SECRET_KEY']='vercel-demo-secret'
os.environ['DJANGO_ALLOWED_HOSTS']='.vercel.app,localhost,127.0.0.1'
os.environ['DATABASE_URL']='sqlite:////tmp/db.sqlite3'
import django; django.setup()
from django.core.asgi import get_asgi_application
_django=get_asgi_application()
async def app(scope, receive, send):
    if scope.get('type')=='http':
        # rewrite /api/index.py to original path if present in headers
        headers=dict(scope.get('headers',[]))
        orig=headers.get(b'x-vercel-original-url',b'').decode()
        if orig:
            from urllib.parse import urlparse; scope=dict(scope); scope['path']=urlparse(orig).path; scope['raw_path']=scope['path'].encode()
    await _django(scope, receive, send)
