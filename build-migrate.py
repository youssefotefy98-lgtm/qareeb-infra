# Regenerates migrate-compose.yml so it carries every file in supabase/migrations.
# Run after adding a migration:  python3 build-migrate.py
import os
c = open('migrate-compose.yml').read()
files = sorted(f for f in os.listdir('supabase/migrations') if f.endswith('.sql'))
cfgs = ''.join(f"      - source: m_{f[:3]}\n        target: /migrations/{f}\n" for f in files)
def body(f):
    t = open('supabase/migrations/' + f).read().replace('$', '$$')
    return '\n'.join(('      ' + l) if l.strip() else '' for l in t.splitlines())
defs = ''.join(f"  m_{f[:3]}:\n    content: |\n{body(f)}\n" for f in files)
head = c[:c.index('    configs:\n')]
cmd = c[c.index('    command:\n'):c.index('\nconfigs:\n') + 1]
tail = 'networks:\n  qareeb_internal:\n    external: true\n'
open('migrate-compose.yml', 'w').write(head + '    configs:\n' + cfgs + cmd + 'configs:\n' + defs + tail)
print('migrations:', files)
