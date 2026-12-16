#!/usr/bin/env bash
# Runs on the GitHub runner for .github/workflows/ops.yml; "vps" is the SSH alias set up there.
# Output goes to an encrypted artifact, so it may contain sensitive details.
set -euo pipefail

TASK="${1:?task}"
ARG="${2:-}"
APP=/opt/twings

remote() { ssh vps "$@"; }

case "$TASK" in
  status)
    remote 'set -x
      . /etc/os-release; echo "$PRETTY_NAME $(uname -m)"; uptime; free -h; df -h /
      sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
      sudo ss -tlnup
      command -v docker && sudo docker compose -f /opt/twings/docker-compose.yml ps -a || true
      sudo docker ps -a --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}" || true
      sudo docker compose ls || true
      cd /opt/twings 2>/dev/null && sudo docker compose exec -T backend sh -c "find /data -type f | head -20; echo files: \$(find /data -type f | wc -l)" || true
      systemctl list-units --type=service --state=running --no-legend "actions.runner.*" "ssh*" "cron*" | cut -c1-90 || true
      cat /etc/ssh/sshd_config.d/*.conf 2>/dev/null; getent passwd | awk -F: "\$3>=1000 && \$3<65534 {print \$1}"
      sudo iptables -S INPUT | head -20
      sudo cat /opt/twings/.env 2>/dev/null || true
      cd /opt/twings 2>/dev/null && sudo docker compose exec -T web wget -qO- \
        --header "Host: $(sudo sed -n "s/^API_DOMAIN=//p" /opt/twings/env/caddy.env)" \
        http://127.0.0.1:8080/api/v1/health/ || true
      sudo journalctl -t twings-deploy -n 20 --no-pager || true'
    ;;

  smtp-check)
    remote 'set -e
      echo "=== VPS Public IP ==="
      curl -4 -s -m 5 https://ifconfig.me || true; echo
      echo "=== Backend container SMTP connectivity ==="
      cd /opt/twings && sudo docker compose exec -T backend python -c "
import django, socket, smtplib, ssl, time
django.setup()
from apps.notifications import config as ec, resend

print(\"Configured provider:\", ec.active_provider(), \"fallback:\", ec.fallback_enabled())
sc = ec.smtp_settings()
print(\"SMTP host/port/user/tls/ssl:\", sc[\"host\"], sc[\"port\"], sc[\"username\"], sc[\"use_tls\"], sc[\"use_ssl\"], \"has_pw:\", bool(sc[\"password\"]))

targets = [
    (sc[\"host\"] or \"email.tnginter.com\", 587),
    (sc[\"host\"] or \"email.tnginter.com\", 465),
    (sc[\"host\"] or \"email.tnginter.com\", 25),
    (\"smtp.office365.com\", 587),
    (\"smtp.gmail.com\", 587),
]
for host, port in targets:
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        addrs = sorted({str(i[4][0]) for i in infos})
    except Exception as e:
        print(f\"DNS FAIL {host}: {e}\")
        continue
    t0 = time.monotonic()
    try:
        s = socket.create_connection((host, port), timeout=5)
        banner = \"\"
        if port != 465:
            s.settimeout(3)
            try:
                banner = s.recv(200).decode(\"utf-8\", \"replace\").strip()
            except Exception:
                pass
        s.close()
        print(f\"OK   {host}:{port} {addrs} in {time.monotonic()-t0:.2f}s {banner[:80]}\")
    except Exception as e:
        print(f\"FAIL {host}:{port} {addrs} in {time.monotonic()-t0:.2f}s -> {type(e).__name__}: {e}\")

print(\"=== Django check_smtp_connection() ===\")
print(resend.check_smtp_connection())

print(\"=== Exchange EWS (HTTPS 443) probe ===\")
import requests
ews_url = f\"https://{sc[\"host\"] or \"email.tnginter.com\"}/EWS/Exchange.asmx\"
try:
    r0 = requests.get(ews_url, timeout=8)
    print(\"GET EWS:\", r0.status_code, \"WWW-Authenticate:\", r0.headers.get(\"WWW-Authenticate\"))
    if sc[\"username\"] and sc[\"password\"]:
        soap = (
            \"<?xml version=\\\"1.0\\\" encoding=\\\"utf-8\\\"?>\"
            \"<soap:Envelope xmlns:soap=\\\"http://schemas.xmlsoap.org/soap/envelope/\\\" \"
            \"xmlns:t=\\\"http://schemas.microsoft.com/exchange/services/2006/types\\\" \"
            \"xmlns:m=\\\"http://schemas.microsoft.com/exchange/services/2006/messages\\\">\"
            \"<soap:Body><m:GetFolder><m:FolderShape><t:BaseShape>IdOnly</t:BaseShape></m:FolderShape>\"
            \"<m:FolderIds><t:DistinguishedFolderId Id=\\\"sentitems\\\"/></m:FolderIds>\"
            \"</m:GetFolder></soap:Body></soap:Envelope>\"
        )
        r1 = requests.post(
            ews_url,
            data=soap.encode(\"utf-8\"),
            headers={\"Content-Type\": \"text/xml; charset=utf-8\"},
            auth=(sc[\"username\"], sc[\"password\"]),
            timeout=10,
        )
        print(\"POST EWS (Basic):\", r1.status_code, r1.text[:250].replace(\"\\n\", \" \"))
except Exception as e:
    print(\"EWS ERR:\", type(e).__name__, e)
" || true'
    ;;

  bootstrap)
    [[ "$CI_DEPLOY_PUBKEY" =~ ^ssh-ed25519\  ]] || { echo "repository variable CI_DEPLOY_PUBKEY missing"; exit 1; }
    # bootstrap.sh restarts Docker and rewrites sshd/firewall: only for a host that runs nothing else.
    foreign=$(remote 'sudo docker ps --format "{{.Names}}" 2>/dev/null | grep -v "^twings-" || true')
    [[ -z "$foreign" ]] || { echo "refusing: host runs other containers:"; echo "$foreign"; exit 1; }
    remote 'rm -rf /tmp/twings-infra && mkdir -p /tmp/twings-infra'
    tar -C infra -czf - . | remote 'tar -C /tmp/twings-infra -xzf -'
    printf '%s\n' "$CI_DEPLOY_PUBKEY" | remote 'cat > /tmp/ci-deploy.pub'
    remote 'sudo bash /tmp/twings-infra/vps/bootstrap.sh /tmp/ci-deploy.pub && rm -rf /tmp/twings-infra /tmp/ci-deploy.pub'
    # Same login must still work after the SSH hardening.
    remote 'echo "admin SSH still OK after hardening"'
    ;;

  setup-shared)
    [[ "$CI_DEPLOY_PUBKEY" =~ ^ssh-ed25519\  ]] || { echo "repository variable CI_DEPLOY_PUBKEY missing"; exit 1; }
    remote 'rm -rf /tmp/twings-infra && mkdir -p /tmp/twings-infra'
    tar -C infra -czf - . | remote 'tar -C /tmp/twings-infra -xzf -'
    printf '%s\n' "$CI_DEPLOY_PUBKEY" | remote 'cat > /tmp/ci-deploy.pub'
    remote 'sudo bash /tmp/twings-infra/vps/setup-shared.sh /tmp/ci-deploy.pub; rc=$?; rm -rf /tmp/twings-infra /tmp/ci-deploy.pub; exit $rc'
    ;;

  sync-env)
    [[ -n "$ENV_BUNDLE" ]] || { echo "secret VPS_ENV_BUNDLE missing"; exit 1; }
    printf '%s' "$ENV_BUNDLE" | base64 -d | remote "set -e
      t=\$(mktemp -d); trap 'rm -rf \$t' EXIT
      tar -C \$t -xzf -
      for f in \$t/*.env; do sudo install -m 600 -o root -g root \"\$f\" $APP/env/; done
      sudo ls -l $APP/env/
      # Recreate only what already runs (picks up the new env): never start Moodle before deploy.sh installed it.
      if [ -f $APP/.env ]; then cd $APP && running=\$(sudo docker compose ps --services --status running | tr '\n' ' ') && [ -n \"\$running\" ] && sudo docker compose up -d \$running; fi"
    ;;

  gateway-sync)
    # Adds/updates the TWings block in the shared gateway's Caddyfile (approved by the owner).
    remote "sudo $APP/bin/gateway-sync.sh && sudo bash -c 'source $APP/env/gateway.env && echo \"gateway sends X-Gateway-Auth to TWings: \$(grep -c \"header_up X-Gateway-Auth \" \"\$GATEWAY_FILE\") upstream(s)\"' && sudo docker logs --since 2m \$(sudo sed -n 's/^GATEWAY_CONTAINER=//p' $APP/env/gateway.env) 2>&1 | grep -i -E 'twings|tuyensinh|certificate|error' | tail -30"
    ;;

  smoke)
    # From the GitHub runner (public internet), not the VPS: what a visitor sees.
    web=https://twings.edu.vn api=https://api-tuyensinh.twings.edu.vn
    for u in "$api/api/v1/health/" "$web/" "$web/some/client/route" "$api/api/v1/public/courses/" "http://twings.edu.vn/" "https://www.twings.edu.vn/" "https://tuyensinh.twings.edu.vn/"; do
      curl -s -o /tmp/body -m 30 -w "%{http_code} $u -> %{redirect_url}\n" "$u" || echo "FAIL $u"
      head -c 200 /tmp/body; echo
    done
    echo "--- Django pages behind the web container (an unknown token must be a Django 404, not the SPA)"
    for u in "$web/doi-tac/khong-hop-le/" "$web/xac-minh/KHONGCO/" "$web/bien-nhan/x/"; do
      curl -s -o /dev/null -m 30 -w "%{http_code} $u
" "$u" || echo "FAIL $u"
    done
    echo "--- web headers"; curl -sI -m 30 "$web/" | grep -i -E "strict|content-security|x-frame|cache-control|^server"
    echo "--- CORS preflight from the site"
    curl -s -o /dev/null -D - -m 30 -X OPTIONS -H "Origin: $web" -H "Access-Control-Request-Method: POST" \
      "$api/api/v1/auth/login/" | grep -i -E "^HTTP|access-control-allow-(origin|credentials)"
    echo "--- test domain (same site, same-origin API, not indexed)"
    test=https://twings.tunghr.io.vn
    for u in "$test/" "$test/api/v1/health/" "$web/api/v1/public/courses/" "$test/robots.txt"; do
      curl -s -o /tmp/body -m 30 -w "%{http_code} $u
" "$u" || echo "FAIL $u"; head -c 80 /tmp/body; echo
    done
    curl -sI -m 30 "$test/" | grep -i "x-robots-tag" || echo "MISSING x-robots-tag"
    curl -s -m 30 "$test/robots.txt" | grep -qx "Disallow: /" && echo "robots.txt disallows all" || echo "MISSING robots disallow"
    echo "--- LMS (Moodle) at /learn; its web service API must not be reachable from the internet"
    for u in "$web/learn/login/index.php" "$test/learn/login/index.php" "$web/learn/webservice/rest/server.php"; do
      curl -s -o /dev/null -m 30 -w "%{http_code} $u
" "$u" || echo "FAIL $u"
    done
    echo "--- staff CMS at /app (SPA shell, not indexed)"
    curl -s -o /dev/null -D /tmp/h -m 30 -w "%{http_code} $web/app
" "$web/app"; grep -i "x-robots-tag" /tmp/h || echo "MISSING x-robots-tag on /app"
    echo "--- nothing but the gateway is reachable from the internet"
    for port in 5432 8000 8080 8081 2019; do
      timeout 5 bash -c "</dev/tcp/$VPS_HOST/$port" 2>/dev/null && echo "OPEN $port" || echo "closed $port"
    done
    echo "--- certificates"
    for h in tuyensinh.twings.edu.vn api-tuyensinh.twings.edu.vn; do
      echo | openssl s_client -connect "$h:443" -servername "$h" 2>/dev/null | openssl x509 -noout -issuer -subject -enddate
    done
    ;;

  backup)
    # Run the nightly backup now and show where it went (R2 when configured, else /var/backups/twings).
    remote "sudo $APP/bin/backup.sh && sudo journalctl -t twings-backup -n 3 --no-pager"
    ;;

  restore-drill)
    # Restore the newest backup into a throwaway Postgres on this runner and check it (never on the VPS).
    bash infra/ops/restore_drill.sh
    ;;

  storage-check)
    # Write, read back and delete a probe file through Django's storages (R2 or local volume).
    remote "cd $APP && sudo docker compose exec -T backend python -c '
import urllib.request
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage, storages
for name, st in ((\"default\", default_storage), (\"private\", storages[\"private\"])):
    p = st.save(\"healthcheck/probe.txt\", ContentFile(b\"ok\"))
    url = st.url(p)
    print(name, type(st).__name__, \"saved\", p, \"->\", url.split(\"?\")[0])
    if name == \"default\":
        req = urllib.request.Request(url, headers={\"User-Agent\": \"Mozilla/5.0 twings-storage-check\"})
        print(\"  public GET:\", urllib.request.urlopen(req, timeout=10).read())
    st.delete(p)
    print(\"  deleted:\", not st.exists(p))
'"
    ;;

  publish-about)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py publish_about_page"
    ;;

  lms-usage)
    # Read-only: how much a vendored Moodle plugin is used, before removing it from lms/.
    remote "cd $APP && sudo docker compose exec -T lms php -r '
define(\"CLI_SCRIPT\", true);
require \"/var/www/moodle/config.php\";
\$dbman = \$DB->get_manager();
foreach ([\"customcert\", \"attendance\"] as \$m) {
    \$n = \$dbman->table_exists(\$m) ? \$DB->count_records(\$m) : \"no table\";
    \$cm = \$DB->count_records_sql(\"SELECT COUNT(1) FROM {course_modules} cm JOIN {modules} m ON m.id = cm.module WHERE m.name = ?\", [\$m]);
    echo \$m, \": instances=\", \$n, \" course_modules=\", \$cm, PHP_EOL;
}
echo \"customcert_issues: \", \$dbman->table_exists(\"customcert_issues\") ? \$DB->count_records(\"customcert_issues\") : \"no table\", PHP_EOL;
'"
    ;;

  lms-check)
    # Moodle install/setup log + a real web service call from the backend over the internal network.
    remote "sudo tail -n 40 /var/log/twings-lms.log; cd $APP && sudo docker compose ps lms lms-cron && sudo docker compose exec -T backend python -c '
from apps.lms import moodle
info = moodle.call(\"core_webservice_get_site_info\")
print(\"site:\", info[\"sitename\"], \"| release:\", info[\"release\"], \"| ws user:\", info[\"username\"], \"| lang:\", info[\"lang\"])
print(\"functions:\", sorted(f[\"name\"] for f in info[\"functions\"]))
' && sudo docker compose exec -T lms php -r '
\$r = @file_get_contents(\"https://tuyensinh.twings.edu.vn/api/v1/health/\", false, stream_context_create([\"http\" => [\"timeout\" => 10]]));
echo \"lms -> public site (hairpin): \", \$r === false ? \"FAILED\" : \$r, PHP_EOL;
' && sudo docker compose exec -T lms-cron php -r '
\$ctx = stream_context_create([\"http\" => [\"method\" => \"POST\", \"header\" => \"Content-Type: application/json\", \"content\" => \"{}\", \"timeout\" => 10, \"ignore_errors\" => true]]);
@file_get_contents(\"http://backend:8000/api/v1/webhooks/lms/\", false, \$ctx);
\$status = isset(\$http_response_header[0]) ? \$http_response_header[0] : \"no answer\";
echo \"lms-cron -> backend learning events (unsigned, 403 expected): \", \$status, PHP_EOL;
'"
    ;;

  lms-e2e)
    # End-to-end: a throwaway paid order must yield a Moodle account + enrolment; everything test-only
    # is removed afterwards (the course shell stays: it is the real course's LMS space).
    remote "cd $APP && sudo docker compose exec -T backend python manage.py shell -c '
from django.db import transaction
from apps.catalog.models import Course
from apps.crm.models import Order
from apps.lms.models import LmsEnrollment
course = Course.objects.order_by(\"title\").first()
with transaction.atomic():
    order = Order.objects.create(customer_name=\"Kiểm Thử LMS\", customer_email=\"lms-e2e@example.invalid\", course=course, amount=1)
    order.status = \"paid\"
    order.save()
e = LmsEnrollment.objects.get(order=order)
print(\"course:\", course.slug, \"| enrollment:\", e.status, \"| moodle user:\", e.moodle_user_id, \"| moodle course:\", e.moodle_course_id, \"| error:\", e.last_error or \"-\")
order.delete()
print(\"test order removed\")
' && sudo docker compose exec -T lms php -r '
define(\"CLI_SCRIPT\", true);
require \"/var/www/moodle/config.php\";
\$u = \$DB->get_record(\"user\", [\"email\" => \"lms-e2e@example.invalid\", \"deleted\" => 0]);
if (\$u) { \$n = count(enrol_get_users_courses(\$u->id)); delete_user(\$u); echo \"moodle: test user had \$n course(s), deleted\n\"; } else { echo \"moodle: test user NOT found\n\"; }
'"
    ;;

  test-learner)
    # A real paid test order (amount 0) for the given e-mail: the LMS enrolment creates the Moodle
    # account and Moodle e-mails the login. Kept until deleted from the CMS.
    remote "cd $APP && sudo docker compose exec -T backend python manage.py shell -c '
from django.db import transaction
from apps.catalog.models import Course
from apps.crm.models import Order
from apps.lms.models import LmsEnrollment
course = Course.objects.order_by(\"title\").first()
with transaction.atomic():
    order = Order.objects.create(customer_name=\"Học Viên Test\", customer_email=\"$ARG\", course=course, amount=0,
                                 crm_status=\"potential\", interested_course=\"[TEST] học thử LMS\")
    order.status = \"paid\"
    order.save()
e = LmsEnrollment.objects.get(order=order)
print(\"order:\", order.order_code, \"| course:\", course.title, \"| lms:\", e.status, \"| moodle user:\", e.moodle_user_id, \"| new account:\", e.user_created, \"| error:\", e.last_error or \"-\")
'"
    ;;

  lms-admin-check)
    # Exercise the CMS LMS features against the real Moodle (read-only, except preparing the
    # super admin's own Moodle access exactly like the "Mở Moodle" button does).
    remote "cd $APP && sudo docker compose exec -T backend python manage.py shell -c '
from apps.accounts.models import User
from apps.lms import overview
o = overview.learner_overview(\"tunglh.com@gmail.com\")
print(\"learner:\", o[\"user\"] and o[\"user\"][\"email\"], \"| courses:\", [(c[\"fullname\"][:30], c[\"progress\"], c[\"completed\"], c[\"grade\"]) for c in o[\"courses\"]])
rows = overview.course_catalog()
print(\"catalog:\", [(r[\"slug\"][:28], r[\"paidOrders\"], r[\"moodle\"] and r[\"moodle\"][\"students\"]) for r in rows])
mapped = [r for r in rows if r[\"moodle\"]]
if mapped:
    print(\"learners:\", [(l[\"email\"], l[\"progress\"], l[\"inactive\"], l[\"order\"] and l[\"order\"][\"orderCode\"]) for l in overview.course_learners(mapped[0][\"moodle\"][\"id\"])])
admin = User.objects.filter(role=\"super_admin\").order_by(\"date_joined\").first()
print(\"staff access:\", overview.ensure_staff_access(admin))
'"
    ;;

  lms-intake-check)
    # Plugins present, one real intake provisioned (copied from its template), completion sync run.
    remote "cd $APP && sudo docker compose exec -T lms php -r '
define(\"CLI_SCRIPT\", true);
require \"/var/www/moodle/config.php\";
foreach ([\"mod_attendance\", \"block_completion_progress\", \"report_customsql\", \"local_twings\"] as \$p) {
    \$i = core_plugin_manager::instance()->get_plugin_info(\$p);
    echo \$p, \": \", \$i ? (\$i->versiondb ?: \"NOT INSTALLED\") : \"MISSING\", PHP_EOL;
}
' && sudo docker compose exec -T backend python manage.py shell -c '
from apps.catalog.models import Cohort
from apps.lms.services import provision_cohort
c = Cohort.objects.exclude(status=\"completed\").select_related(\"course\").order_by(\"start_date\").first()
print(\"intake:\", c and (c.course.title[:40], c.name, c.start_date))
if c:
    print(\"provision:\", provision_cohort(c))
    print(\"again (idempotent):\", provision_cohort(c))
' && sudo docker compose exec -T backend python manage.py sync_lms_completion"
    ;;

  catalog-report)
    # Courses, programs and sales per course: input for pricing / bundling decisions.
    remote "cd $APP && sudo docker compose exec -T backend python manage.py shell -c '
from django.db.models import Count, Q
from apps.catalog.models import Course, Program
for c in Course.objects.annotate(n=Count(\"orders\", filter=Q(orders__learning_access=True))).order_by(\"category\", \"sort_order\"):
    print(\"course\", c.slug, \"|\", c.title[:60], \"|\", c.category, \"|\", c.level, \"|\", c.price, \"/\", c.original_price, \"| pub\", c.is_published, \"| inst\", c.installment_count, \"| sold\", c.n)
for p in Program.objects.all():
    print(\"program\", p.slug, \"|\", p.title, \"|\", p.price, \"| pub\", p.is_published, \"|\", [x.course.slug for x in p.program_courses.all()])
from apps.catalog.models import Cohort
for k in Cohort.objects.select_related(\"course\").order_by(\"course__title\", \"start_date\"):
    print(\"class\", k.course.slug, \"| course\", k.course.status, \"|\", k.name[:50], \"|\", k.audience, k.status, \"| start\", k.start_date, \"| deadline\", k.registration_deadline, \"| web\", k.is_published, k.slug or \"-\", \"|\", k.website_state()[1], \"| orders\", k.orders.count())
'"
    ;;

  purge-drafts-preview|purge-drafts)
    # The demo / test courses (drafts: Google, Meta, iMBA, AI Agents, ML Stanford, 2 x "Khóa Học Nghiệp
    # Vụ Mới 2026") with their classes, orders and leads, and the 2 default "Banner Chương Trình Mới 2026"
    # banners. The preview changes nothing; purge-drafts takes a backup first.
    purge="python manage.py purge_courses --with-payments"
    for slug in phan-tich-du-lieu-google chuyen-nganh-lap-trinh-frontend-meta       bang-thac-si-quan-tri-kinh-doanh-imba-illinois xay-dung-cac-dai-ly-ai-agents       chuyen-nganh-machine-learning-stanford khoa-hoc-moi-1791267908310 khoa-hoc-moi-1791267902631; do
      purge="$purge --course $slug"
    done
    purge="$purge --banner ce0f90eb95388bcc --banner 424e6f1c55368433"
    if [[ "$TASK" == purge-drafts ]]; then
      remote "sudo $APP/bin/backup.sh && cd $APP && sudo docker compose exec -T backend $purge --apply"
    else
      remote "cd $APP && sudo docker compose exec -T backend $purge"
    fi
    ;;

  import-courses-preview|import-courses|import-courses-publish)
    # The courses of docs/Thong tin khoa hoc*.{xlsx,pdf} (backend/apps/catalog/data/khoa_hoc_2026_11.json):
    # created or updated by slug. import-courses leaves new courses as drafts, import-courses-publish also
    # puts on sale those that pass the checklist; both take a backup first. The preview changes nothing.
    import="python manage.py import_courses"
    case "$TASK" in
      import-courses) remote "sudo $APP/bin/backup.sh && cd $APP && sudo docker compose exec -T backend $import --apply" ;;
      import-courses-publish) remote "sudo $APP/bin/backup.sh && cd $APP && sudo docker compose exec -T backend $import --apply --publish" ;;
      *) remote "cd $APP && sudo docker compose exec -T backend $import" ;;
    esac
    ;;

  lms-external-cleanup-preview|lms-external-cleanup)
    # Moodle courses / accounts made by mistake for classes taught on another platform (02/11/2026):
    # removed; the apply takes a backup first. Sends nothing.
    cmd="python manage.py cleanup_external_moodle"
    if [[ "$TASK" == lms-external-cleanup ]]; then
      result=$(remote "sudo $APP/bin/backup.sh && cd $APP && sudo docker compose exec -T backend $cmd --apply")
      echo "$result"
      line=$(grep '^MOODLE_DELETE ' <<<"$result" || true)
      courses=$(sed -n 's/.* courses=\([0-9,]*\).*/\1/p' <<<"$line")
      users=$(sed -n 's/.* users=\([0-9,]*\).*/\1/p' <<<"$line")
      # Moodle's own deletion (only courses made for an intake: idnumber "cohort:…"; never an admin).
      remote "cd $APP && sudo docker compose exec -T lms php -- '$courses' '$users'" <<'PHP'
<?php
define('CLI_SCRIPT', true);
require('/var/www/moodle/config.php');
require_once($CFG->dirroot . '/course/lib.php');
require_once($CFG->dirroot . '/user/lib.php');
\core\session\manager::set_user(get_admin());
foreach (array_filter(explode(',', $argv[1] ?? '')) as $id) {
    $course = $DB->get_record('course', ['id' => (int) $id]);
    if ($course && str_starts_with((string) $course->idnumber, 'cohort:')) {
        delete_course($course, false);
        echo "deleted course $id\n";
    } else {
        echo "skipped course $id\n";
    }
}
foreach (array_filter(explode(',', $argv[2] ?? '')) as $id) {
    $user = $DB->get_record('user', ['id' => (int) $id, 'deleted' => 0]);
    if ($user && !is_siteadmin($user) && $user->auth === 'manual') {
        delete_user($user);
        echo "deleted user $id\n";
    } else {
        echo "skipped user $id\n";
    }
}
fix_course_sortorder();
PHP
    else
      remote "cd $APP && sudo docker compose exec -T backend $cmd"
    fi
    ;;

  legacy-crm-audit)
    # Read-only: the old CRM's imported records checked (counts and order codes only). Changes nothing.
    remote "cd $APP && sudo docker compose exec -T backend python manage.py legacy_crm_audit"
    ;;

  legacy-crm-preview|legacy-crm)
    # The CRM kept before this system (apps.crm.legacy_import), from the LEGACY_CRM secret of the "ops"
    # environment (never in the repository): legacy-crm takes a backup, then imports; e-mails nobody.
    [[ -n "${LEGACY_CRM:-}" ]] || { echo "secret LEGACY_CRM missing"; exit 1; }
    import="python manage.py import_legacy_crm -"
    if [[ "$TASK" == legacy-crm ]]; then
      remote "sudo $APP/bin/backup.sh" && printf '%s' "$LEGACY_CRM" | remote "cd $APP && sudo docker compose exec -T backend $import --apply"
    else
      printf '%s' "$LEGACY_CRM" | remote "cd $APP && sudo docker compose exec -T backend $import"
    fi
    ;;

  gateway-check)
    # Read-only: the TWings block in the shared gateway, its certificate log lines, and what each TWings
    # hostname answers on this VPS (DNS bypassed with --resolve), plus what public DNS says.
    for h in twings.edu.vn www.twings.edu.vn tuyensinh.twings.edu.vn; do
      echo "dns $h: $(getent ahostsv4 $h | awk '{print $1}' | sort -u | tr '
' ' ')"
    done
    remote "cd $APP && gw=\$(sudo sed -n 's/^GATEWAY_CONTAINER=//p' env/gateway.env); f=\$(sudo sed -n 's/^GATEWAY_FILE=//p' env/gateway.env)
      echo '--- gateway block'; sudo sed -n '/>>> twings/,/<<< twings/p' \$f
      echo '--- host file vs file seen inside the gateway (differ = stale bind mount)'; sudo md5sum \$f | cut -c1-12; sudo docker exec \$gw md5sum /etc/caddy/Caddyfile | cut -c1-12; sudo docker exec \$gw grep -c twings.edu.vn /etc/caddy/Caddyfile || true
      echo '--- vps dns'; for h in twings.edu.vn www.twings.edu.vn tuyensinh.twings.edu.vn; do echo \"\$h: \$(getent ahostsv4 \$h | awk 'NR==1{print \$1}')\"; done
      echo '--- caddy.env'; sudo grep -E '^(WEB|API|TEST|REDIRECT)_DOMAIN' env/caddy.env
      echo '--- certificate log'; sudo docker logs --since 3h \$gw 2>&1 | grep -E 'twings\.edu\.vn' | grep -iE 'obtain|certificate|challenge|acme|error' | tail -25 | cut -c1-600"
    ip=$(ssh -G vps | awk '/^hostname /{print $2}')
    echo "--- https via vps ip"
    for h in twings.edu.vn www.twings.edu.vn tuyensinh.twings.edu.vn; do
      curl -s -o /dev/null -m 30 --resolve "$h:443:$ip" -w "%{http_code} https://$h/ -> %{redirect_url}
" "https://$h/" || echo "FAIL $h (TLS / no certificate yet)"
    done
    ;;

  fix-host-perms)
    # Idempotent and limited to permissions: credentials of the self-hosted GitHub runners on this host
    # (a runner's .credentials lets anyone who reads it impersonate the runner and receive jobs with their
    # secrets) become readable by their owner (the runner's user) only. Nothing restarts.
    remote 'sudo find /home -maxdepth 3 -path "/home/*/actions-runner*/*" -type f \( -name ".credentials*" -o -name ".runner" -o -name ".env" -o -name ".path" \) -perm /go=rwx -print -exec chmod go-rwx {} + ; echo done'
    ;;

  security-audit)
    # READ-ONLY. 1) On the VPS: host, SSH, firewall, Docker, every product's containers, secrets on disk,
    # compromise indicators, TWings/Moodle settings (infra/ops/security_audit.sh). 2) From this runner
    # (the public internet): every site of the shared gateway: open ports, headers, files that must not
    # be served, TLS. Copied to a file first: under `bash -s` a command reading stdin would eat the script.
    f=$(remote 'mktemp /tmp/twings-audit.XXXXXX')   # private file: nobody else can swap what root runs
    remote "cat > $f" < infra/ops/security_audit.sh
    remote "sudo bash $f; rc=\$?; rm -f $f; exit \$rc" | tee /tmp/audit.txt || true
    ip=$(ssh -G vps | awk '/^hostname /{print $2}')
    echo; echo "==================== from the internet: open TCP ports on the VPS"
    for port in 21 22 23 25 53 80 110 111 135 139 143 443 445 993 995 1433 1521 2019 2375 2376 3000 3001 3306 \
                4000 5000 5432 5601 5672 6379 6443 7474 8000 8008 8080 8081 8088 8443 8888 9000 9090 9100 9200 \
                9300 9443 10000 11211 15672 27017; do
      timeout 3 bash -c "</dev/tcp/$ip/$port" 2>/dev/null && echo "OPEN $port"
    done
    sites=$(sed -n '/^sites served:/,/^---/p' /tmp/audit.txt | grep -vE '^(sites served:|---)' \
      | sed -E 's#^https?://##; s#[:/].*$##' | grep -E '^[A-Za-z0-9*.-]+\.[A-Za-z]{2,}$' | grep -v '^\*' | sort -u)
    for h in $sites; do
      echo; echo "==================== from the internet: $h"
      curl -s -o /dev/null -D /tmp/h -m 20 --resolve "$h:443:$ip" -w "%{http_code} https://$h/ -> %{redirect_url}\n" "https://$h/" || { echo "unreachable"; continue; }
      for hdr in strict-transport-security content-security-policy x-frame-options x-content-type-options; do
        grep -qi "^$hdr:" /tmp/h && echo "  ok  $hdr" || echo "  !!  missing $hdr"
      done
      grep -iE '^(server|x-powered-by|via|x-aspnet-version):' /tmp/h | sed 's/^/  info /'
      for path in /.env /.env.production /.git/HEAD /.git/config /config.json /.DS_Store /server-status /phpinfo.php \
                  /actuator/env /actuator/health /swagger-ui.html /swagger/index.html /api/docs /docs /openapi.json \
                  /graphql /admin/ /wp-login.php /debug /metrics /backup.zip /dump.sql /.vscode/settings.json \
                  /storage/logs/laravel.log /web.config /package.json /docker-compose.yml; do
        code=$(curl -s -o /tmp/b -m 15 --resolve "$h:443:$ip" -w '%{http_code} %{size_download} %{content_type}' "https://$h$path")
        # SPAs answer every path with their index.html: only report bodies that are not the HTML shell.
        if [[ "$code" == 200* ]] && ! head -c 400 /tmp/b | grep -qiE '<!doctype html|<html'; then
          echo "  !!  $path -> $code: $(head -c 120 /tmp/b | tr -cd '[:print:]')"
        fi
      done
      echo | timeout 15 openssl s_client -connect "$ip:443" -servername "$h" 2>/dev/null \
        | openssl x509 -noout -enddate -issuer 2>/dev/null | sed 's/^/  tls /'
      curl -s -o /dev/null -m 15 -w "  http -> %{http_code} %{redirect_url}\n" --resolve "$h:80:$ip" "http://$h/"
    done
    ;;

  gateway-headers-preview)
    # Read-only: what gateway-headers.sh would change in the shared gateway, validated by its Caddy.
    remote "sudo $APP/bin/gateway-headers.sh --dry-run"
    ;;

  gateway-headers)
    # Baseline security headers on every gateway site (approved by the owner 2026-11-03), then what
    # each site answers. Backup + validation + graceful reload + restore on failure.
    remote "sudo $APP/bin/gateway-headers.sh"
    ip=$(ssh -G vps | awk '/^hostname /{print $2}')
    hosts=$(remote "sudo bash -c 'source $APP/env/gateway.env && cat \"\$GATEWAY_FILE\"'" \
      | grep -E '^[^#[:space:](][^{]*[{][[:space:]]*$' | sed 's/[{].*//' | tr ',' ' ')
    for h in $hosts; do
      curl -s -o /dev/null -D /tmp/h -m 20 --resolve "$h:443:$ip" -w "%{http_code} $h: " "https://$h/" || echo -n "FAIL $h: "
      echo "$(grep -ciE '^(strict-transport-security|x-content-type-options|referrer-policy):' /tmp/h)/3 headers, server=$(grep -i '^server:' /tmp/h | tr -d '\r' | cut -c9-)"
    done
    ;;

  gateway-diff)
    # Read-only: how the gateway Caddyfile on the host differs from the copy the running container sees.
    remote "cd $APP && gw=\$(sudo sed -n 's/^GATEWAY_CONTAINER=//p' env/gateway.env); f=\$(sudo sed -n 's/^GATEWAY_FILE=//p' env/gateway.env)
      echo '--- gateway mounts (source -> destination)'; sudo docker inspect -f '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}' \$gw
      echo "--- GATEWAY_FILE=\$f"
      echo '--- imports in host file'; sudo grep -n 'import' \$f || echo none
      sudo docker exec \$gw cat /etc/caddy/Caddyfile > /tmp/gw-container.caddy
      echo '--- diff container -> host'; sudo diff /tmp/gw-container.caddy \$f; rm -f /tmp/gw-container.caddy
      echo '--- validate host file with the gateway caddy'; sudo cat \$f | sudo docker exec -i \$gw caddy validate --config /dev/stdin --adapter caddyfile 2>&1 | tail -3"
    ;;

  seo-check)
    # From the GitHub runner (public internet): what Google and link-preview bots (Facebook, Zalo) get.
    python3 infra/ops/seo_check.py "${ARG:-https://twings.edu.vn}"
    ;;

  smoke-host)
    # Like smoke, but the domains are forced to this VPS's IP: checks a new / moved machine before DNS points to it.
    ip=$(ssh -G vps | awk '/^hostname /{print $2}')
    for h in api-tuyensinh.twings.edu.vn tuyensinh.twings.edu.vn twings.tunghr.io.vn; do
      for path in /api/v1/health/ / /khoa-hoc /learn/login/index.php; do
        curl -s -o /dev/null -m 30 --resolve "$h:443:$ip" -w "%{http_code} https://$h$path
" "https://$h$path" || echo "FAIL $h$path"
      done
    done
    curl -s -m 30 --resolve "twings.tunghr.io.vn:443:$ip" https://twings.tunghr.io.vn/api/v1/public/courses/ | head -c 160 || true; echo
    echo "--- details"
    curl -sS -o /dev/null -m 20 -w "http:80 %{http_code}
" --resolve "twings.tunghr.io.vn:80:$ip" http://twings.tunghr.io.vn/ 2>&1 | tail -1 || true
    curl -sS -o /dev/null -m 20 -w "https:443 %{http_code}
" --resolve "twings.tunghr.io.vn:443:$ip" https://twings.tunghr.io.vn/ 2>&1 | tail -1 || true
    curl -sSk -o /dev/null -m 20 -w "https:443 (no cert check) %{http_code}
" --resolve "twings.tunghr.io.vn:443:$ip" https://twings.tunghr.io.vn/ 2>&1 | tail -1 || true
    timeout 10 bash -c "</dev/tcp/$ip/443" && echo "tcp 443 open" || echo "tcp 443 closed/filtered"
    timeout 10 bash -c "</dev/tcp/$ip/80" && echo "tcp 80 open" || echo "tcp 80 closed/filtered"
    ;;

  gateway-logs)
    # Read-only: certificate / routing lines of the shared gateway for TWings hostnames.
    remote "cd $APP && gw=\$(sudo sed -n 's/^GATEWAY_CONTAINER=//p' env/gateway.env 2>/dev/null); gw=\${gw:-caddy-gateway};
      sudo docker logs --since 12h \$gw 2>&1 | grep -iE 'twings|tunghr|acme|certificate|obtain|challenge|error' | tail -60"
    ;;

  hostkey)
    # Public host key of the machine, to pin in VPS_KNOWN_HOSTS (public data).
    remote 'cat /etc/ssh/ssh_host_ed25519_key.pub; hostname'
    ;;

  journey-audit)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py journey_audit"
    ;;

  crm-data-check)
    # Read-only: CRM data left by older screens (paid stage without payment, fake PIC / campaign
    # defaults, text-only classes, legacy payment columns, learners). Changes nothing.
    remote "cd $APP && sudo docker compose exec -T backend python manage.py crm_data_check --json"
    ;;

  seed-sales)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py seed_sales_setup"
    ;;

  logs)
    remote "cd $APP && sudo docker compose logs --no-color --tail=300; sudo tail -n 50 /var/log/twings-backup.log 2>/dev/null || true"
    ;;

  seed-content)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py seed_content"
    ;;

  publish-news)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py publish_news"
    ;;

  publish-news-batch2)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py publish_news_batch2"
    ;;

  publish-partnership-news)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py publish_partnership_news"
    ;;
  publish-course-08-news)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py publish_course_08_news"
    ;;
  publish-homepage-cards)
    remote "cd $APP && sudo docker compose exec -T backend python manage.py publish_homepage_cards"
    ;;

  create-admin)
    # A fresh random password per run, shown only in the encrypted output (never in the repo or the log).
    pw="$(openssl rand -base64 18 | tr -d '/+=')"
    remote "cd $APP && \
      sudo docker compose exec -T backend python manage.py ensure_admin --email '$ARG' --password '$pw' --reset-password && \
      sudo docker compose exec -T backend python manage.py axes_reset && echo \"admin account '$ARG' configured.\""
    echo "initial password for $ARG: $pw (change it after the first login)"
    ;;

  restart)
    remote "cd $APP && sudo docker compose up -d --remove-orphans && sudo docker compose ps"
    ;;

  *)
    echo "unknown task: $TASK"; exit 2 ;;
esac
