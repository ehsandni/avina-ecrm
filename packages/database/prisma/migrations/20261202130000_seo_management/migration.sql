CREATE TABLE seo_jobs (
 id UUID PRIMARY KEY, site TEXT NOT NULL, branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 owner_id UUID REFERENCES iam_users(id) ON DELETE RESTRICT ON UPDATE CASCADE, session_id UUID, action TEXT NOT NULL, message TEXT NOT NULL,
 request_key TEXT NOT NULL, payload JSONB NOT NULL DEFAULT '{}', state TEXT NOT NULL DEFAULT 'queued',
 plan JSONB, result JSONB, error TEXT, attempt INTEGER NOT NULL DEFAULT 0,
 lease_until TIMESTAMPTZ(3), available_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
 UNIQUE(site,branch_id,request_key)
);
CREATE INDEX seo_jobs_work ON seo_jobs(state,available_at);
CREATE INDEX seo_jobs_history ON seo_jobs(site,branch_id,created_at DESC);
CREATE TABLE seo_controls (
 site TEXT PRIMARY KEY, branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT ON UPDATE CASCADE, paused BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE seo_usage (
 job_id UUID NOT NULL REFERENCES seo_jobs(id) ON DELETE CASCADE ON UPDATE CASCADE,
 day DATE NOT NULL, kind TEXT NOT NULL, attempt INTEGER NOT NULL, site TEXT NOT NULL,
 PRIMARY KEY(job_id,day,kind,attempt)
);
CREATE INDEX seo_usage_day ON seo_usage(site,kind,day);
INSERT INTO iam_permissions (id,code,module,name,"createdAt")
SELECT gen_random_uuid(), 'seo.' || action, 'seo', label, now() FROM (VALUES
 ('read','مشاهدهٔ سئو'),('draft','تهیهٔ پیش‌نویس و اصلاح لینک'),('publish','تأیید انتشار'),
 ('rollback','بازگردانی تغییر سئو'),('manage','مدیریت اجرای خودکار سئو')) AS grants(action,label)
ON CONFLICT (code) DO NOTHING;
