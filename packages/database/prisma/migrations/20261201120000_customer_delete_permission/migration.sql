BEGIN;
INSERT INTO iam_permissions (id, code, module, name)
VALUES (gen_random_uuid(), 'customers.delete', 'customers', 'حذف دائمی پرونده مشتری')
ON CONFLICT (code) DO NOTHING;

INSERT INTO iam_role_permissions ("roleId", "permissionId")
SELECT r.id, p.id FROM iam_roles r CROSS JOIN iam_permissions p
WHERE r.code = 'administrator' AND p.code = 'customers.delete'
ON CONFLICT DO NOTHING;
COMMIT;
