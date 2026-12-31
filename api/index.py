import os, sys, traceback
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
os.environ['DJANGO_SETTINGS_MODULE']='config.settings'
os.environ.setdefault('DJANGO_DEBUG','false')
if not os.environ.get('DJANGO_SECRET_KEY'): os.environ['DJANGO_SECRET_KEY']='vercel-demo-secret'
os.environ['DJANGO_ALLOWED_HOSTS']='.vercel.app,localhost,127.0.0.1'
try:
    import django; django.setup()
    from config.wsgi import application as _wsgi
    _err=None
except Exception:
    _wsgi=None; _err=traceback.format_exc()
def application(environ, start_response):
    if _err:
        start_response('500 Internal Server Error',[('Content-Type','text/plain')]); return [_err.encode()]
    if 'debug' in environ.get('QUERY_STRING',''):
        start_response('200 OK',[('Content-Type','text/plain')]); return [str({k:v for k,v in environ.items() if k.isupper()}).encode()]
    orig=environ.get('HTTP_X_VERCEL_ORIGINAL_URL','')
    if orig:
        from urllib.parse import urlparse; environ['PATH_INFO']=urlparse(orig).path
    try: return list(_wsgi(environ,start_response))
    except Exception:
        start_response('500 Internal Server Error',[('Content-Type','text/plain')]); return [traceback.format_exc().encode()]
app = application
