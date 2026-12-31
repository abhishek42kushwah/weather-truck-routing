import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
os.environ.setdefault('DJANGO_SETTINGS_MODULE','config.settings')
os.environ.setdefault('DJANGO_DEBUG','false')
os.environ.setdefault('DJANGO_SECRET_KEY','vercel-demo-secret-change-in-env')
os.environ.setdefault('DJANGO_ALLOWED_HOSTS','.vercel.app,localhost,127.0.0.1')
os.environ.setdefault('DATABASE_URL','sqlite:////tmp/db.sqlite3')
import django
django.setup()
from django.core.management import call_command
try:
    call_command('migrate','--noinput',verbosity=0)
except Exception:
    pass
from config.wsgi import application
app = application
