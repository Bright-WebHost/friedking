"""Creates the n8n workflow 'Fried King | Super Admin Shift Report' (INACTIVE), reusing YCloud credentials from Chat Replies.
  python scripts/n8n_super_shift_report_workflow.py create <out.json>  -> POSTs it to n8n (inactive)
  python scripts/n8n_super_shift_report_workflow.py build <out.json>   -> only writes the JSON (no network)
Needs N8NKEY and SUPER_SHIFT_REPORT_SECRET (or SUPABASE_SERVICE_ROLE_KEY) in the environment when creating.
Activate it only after supabase/friedking_super_shift_report.sql has been run on the primary Supabase project.
"""
import json, os, sys, uuid, urllib.request

API = 'https://staff.brightmedia.tech/api/v1'
CHAT_REPLIES = 'Ap3fEKiYzKioNjdf'
APP_URL = os.environ.get('FRIEDKING_APP_URL', 'https://friedking.vercel.app').rstrip('/')
cmd, out = sys.argv[1], sys.argv[2]


def call(method, path, body=None):
    req = urllib.request.Request(
        API + path,
        method=method,
        headers={'X-N8N-API-KEY': os.environ['N8NKEY'], 'Content-Type': 'application/json'},
        data=json.dumps(body).encode() if body is not None else None,
    )
    return json.loads(urllib.request.urlopen(req, timeout=60).read() or b'{}')


if cmd == 'create':
    ref = {n['name']: n for n in call('GET', '/workflows/' + CHAT_REPLIES)['nodes']}
    yc_cred = ref['Send WhatsApp']['credentials']
    V = {
        'sched': ref['Every 5 Seconds']['typeVersion'],
        'if': ref['Can Send?']['typeVersion'],
        'code': ref['Prepare Reply']['typeVersion'],
        'http': ref['Send WhatsApp']['typeVersion'],
    }
    secret = os.environ.get('SUPER_SHIFT_REPORT_SECRET') or os.environ['SUPABASE_SERVICE_ROLE_KEY']
else:
    yc_cred = {'httpHeaderAuth': {'id': 'x', 'name': 'x'}}
    V = {'sched': 1.2, 'if': 2.2, 'code': 2, 'http': 4.2}
    secret = 'REPLACE_WITH_SUPER_SHIFT_REPORT_SECRET'

APP_HDR = {
    'parameters': [
        {'name': 'Content-Type', 'value': 'application/json'},
        {'name': 'Authorization', 'value': f'Bearer {secret}'},
    ]
}
YC_HDR = {'parameters': [{'name': 'Content-Type', 'value': 'application/json'}]}


def node(name, type_, params, x, cred=None, version=1, extra=None):
    n = {'id': str(uuid.uuid4()), 'name': name, 'type': type_, 'typeVersion': version, 'position': [x, 0], 'parameters': params}
    if cred:
        n['credentials'] = cred
    if extra:
        n.update(extra)
    return n


BUILD_MESSAGES_JS = f'''// One message per owner number. The report is a consolidated PNG drawn by /api/super/shift-report.
var r = $input.first().json;
var url = '{APP_URL}/api/super/shift-report?t=' + String(r.image_token || '');
var tpl = r.template || {{ name: 'friedking_shift_report_v2', params: [] }};
return (r.recipients || []).map(function (x) {{
  var outgoing = x.in_window
    ? {{ type: 'image', image: {{ link: url, caption: String(r.caption || 'Fried King all-branches shift report') }} }}
    : {{ type: 'template', template: {{ name: tpl.name, language: {{ code: 'en' }}, components: [
        {{ type: 'header', parameters: [{{ type: 'image', image: {{ link: url }} }}] }},
        {{ type: 'body', parameters: (tpl.params || []).map(function (p) {{ return {{ type: 'text', text: String(p) }}; }}) }}
      ] }} }};
  return {{ json: {{ to: String(x.phone || '').replace(/[^0-9]/g, ''), via: x.in_window ? 'image' : 'template', outgoing: outgoing }} }};
}});
'''

nodes = [
    node('Every Minute', 'n8n-nodes-base.scheduleTrigger', {'rule': {'interval': [{'field': 'minutes', 'minutesInterval': 1}]}}, 0, version=V['sched']),
    node('Claim Super Report', 'n8n-nodes-base.httpRequest', {
        'sendHeaders': True, 'headerParameters': APP_HDR, 'method': 'POST',
        'url': f'{APP_URL}/api/super/shift-report/claim',
        'sendBody': True, 'specifyBody': 'json', 'jsonBody': '{}',
        'options': {'timeout': 25000},
    }, 240, version=V['http']),
    node('Send?', 'n8n-nodes-base.if', {
        'conditions': {
            'options': {'caseSensitive': True, 'leftValue': '', 'typeValidation': 'loose', 'version': 3},
            'conditions': [{'id': 's1', 'leftValue': '={{ $json.send }}', 'rightValue': '', 'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}],
            'combinator': 'and',
        },
        'options': {},
    }, 480, version=V['if']),
    node('Build Messages', 'n8n-nodes-base.code', {'jsCode': BUILD_MESSAGES_JS}, 720, version=V['code']),
    node('Send WhatsApp', 'n8n-nodes-base.httpRequest', {
        'method': 'POST', 'url': 'https://api.ycloud.com/v2/whatsapp/messages',
        'authentication': 'genericCredentialType', 'genericAuthType': 'httpHeaderAuth',
        'sendHeaders': True, 'headerParameters': YC_HDR,
        'sendBody': True, 'specifyBody': 'json',
        'jsonBody': '={{ JSON.stringify(Object.assign({ from: "+919742175222", to: "+" + $json.to }, $json.outgoing)) }}',
        'options': {'timeout': 20000, 'response': {'response': {'neverError': True, 'fullResponse': True}}},
    }, 960, yc_cred, V['http'], {'onError': 'continueRegularOutput'}),
    node('Summarize', 'n8n-nodes-base.code', {'jsCode': """// One line per number: sent / FAILED, with the reason when WhatsApp refused it.
var planned = $('Build Messages').all();
var results = $input.all();
var lines = planned.map(function (p, i) {
  var res = (results[i] && results[i].json) || {};
  var code = Number(res.statusCode || 0);
  var body = res.body || res;
  var good = code >= 200 && code < 300 && body && body.id;
  var why = '';
  if (!good) {
    var e = (body && (body.error || body)) || {};
    why = String(e.message || e.code || JSON.stringify(e)).replace(/\\s+/g, ' ').slice(0, 120);
  }
  return String(p.json.to).slice(-10) + ': ' + (good ? 'sent (' + p.json.via + ')' : 'FAILED (' + p.json.via + ') ' + why);
});
return [{ json: { status: lines.join('; ') } }];
"""}, 1200, version=V['code']),
    node('Save Result', 'n8n-nodes-base.httpRequest', {
        'sendHeaders': True, 'headerParameters': APP_HDR, 'method': 'POST',
        'url': f'{APP_URL}/api/super/shift-report/complete',
        'sendBody': True, 'specifyBody': 'json',
        'jsonBody': '={{ JSON.stringify({ status: $json.status }) }}',
        'options': {'timeout': 15000},
    }, 1440, version=V['http']),
]

conns = {
    'Every Minute': {'main': [[{'node': 'Claim Super Report', 'type': 'main', 'index': 0}]]},
    'Claim Super Report': {'main': [[{'node': 'Send?', 'type': 'main', 'index': 0}]]},
    'Send?': {'main': [[{'node': 'Build Messages', 'type': 'main', 'index': 0}], []]},
    'Build Messages': {'main': [[{'node': 'Send WhatsApp', 'type': 'main', 'index': 0}]]},
    'Send WhatsApp': {'main': [[{'node': 'Summarize', 'type': 'main', 'index': 0}]]},
    'Summarize': {'main': [[{'node': 'Save Result', 'type': 'main', 'index': 0}]]},
}

wf = {
    'name': 'Fried King | Super Admin Shift Report',
    'nodes': nodes,
    'connections': conns,
    'settings': {
        'executionOrder': 'v1',
        'saveDataSuccessExecution': 'none',
        'saveDataErrorExecution': 'all',
        'saveManualExecutions': False,
    },
}

if cmd == 'create':
    made = call('POST', '/workflows', wf)
    got = call('GET', '/workflows/' + made['id'])
    json.dump(got, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('created', made['id'], 'active =', got.get('active'))
else:
    json.dump(wf, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('built ->', out)
