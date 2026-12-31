import type { SendEmail } from '../email/signup.js';
import type { openQueue } from './notifications.js';

type Queue=ReturnType<typeof openQueue>;
type Targets={at:number;targets:Record<string,string>};

// One worker per deployment. The lease allows a new process to resume after a crash.
// SMTP acceptance is not an exactly-once guarantee. Retries keep their Message-ID.
export async function deliver(db:Queue,targets:Targets,send:SendEmail,now=Date.now()) {
  db.prepare("INSERT OR REPLACE INTO config VALUES('heartbeat',?)").run(String(now));
  db.prepare("UPDATE deliveries SET status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'queued' END WHERE status='sending' AND due<=?").run(now);
  db.prepare("UPDATE deliveries SET status='failed' WHERE status='queued' AND notice IN (SELECT id FROM notices WHERE at<?)").run(now-86400000);
  if(targets.at>now+30000 || now-targets.at>86400000)return;
  const row=db.prepare(`SELECT d.*, n.at, n.title,n.body,n.kind,n.id FROM deliveries d JOIN notices n ON d.notice=n.id
    JOIN recipients r ON d.principal=r.principal WHERE status='queued' AND due<=?
    ORDER BY n.kind='escalated' DESC,n.id LIMIT 1`).get(now);
  if(!row)return;
  const principal=String(row.principal);
  const recipient=targets.targets[principal];
  if(!recipient) {
    // Allow the next publication to pick up a new opt-in. A current publication
    // without an address means eligibility was withdrawn.
    if(targets.at>Number(row.at)+30000) {
      db.prepare("UPDATE deliveries SET status='cancelled' WHERE principal=? AND status='queued'").run(principal);
      db.prepare('DELETE FROM recipients WHERE principal=?').run(principal);
    } else db.prepare('UPDATE deliveries SET due=? WHERE requestId=?').run(now+10000,row.requestId);
    return;
  }
  const rate=db.prepare("SELECT count(*) n FROM deliveries WHERE principal=? AND status='sent' AND due>?").get(principal,now-3600000);
  if(Number(rate?.n)>=30) {
    db.prepare('UPDATE deliveries SET due=? WHERE requestId=?').run(now+60000,row.requestId);
    return;
  }
  const lease=db.prepare("UPDATE deliveries SET status='sending', attempts=attempts+1,due=? WHERE requestId=? AND status='queued'")
    .run(now+120000,row.requestId);
  if(!lease.changes)return;
  const done=db.prepare('UPDATE deliveries SET status=?,due=? WHERE requestId=?');
  try {
    await send({recipient,requestId:String(row.requestId),subject:'Within Reason · '+String(row.title).replace(/[\r\n]/g,' ').slice(0,130),
      text:row.body+'\n\nNotification '+row.id+' · '+new Date(Number(row.at)).toISOString()});
    done.run('sent',now,row.requestId);
  } catch {
    const delay=[60000,300000,900000][Number(row.attempts)];
    done.run(delay?'queued':'failed',now+(delay??0),row.requestId);
  }
}
