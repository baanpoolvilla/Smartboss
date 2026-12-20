# รายงานการแยกข้อมูลรายบริษัท (TOR แถว 7)

สร้างจากโครงสร้างฐานข้อมูลจริงด้วย `scripts/tor/tenant-report.mjs` เมื่อ 2026-12-20

| กลุ่ม | จำนวนตาราง |
|---|---|
| มีรหัสบริษัทในตาราง (org_id / tenant_id) | 190 (ในนี้เปิด Row Level Security 101) |
| ไม่มีเอง แต่ผูกกับตารางที่มีผ่าน foreign key | 7 |
| ไม่มีทั้งสองอย่าง | 9 |
| รวม | 206 |

## ตารางที่ไม่มีรหัสบริษัทและไม่ผูกกับตารางที่มี

| ตาราง | เหตุผล |
|---|---|
| `core.email_codes` | รหัสยืนยันอีเมลตอนสมัคร ยังไม่มีบริษัท |
| `core.modules` | รายชื่อโมดูลของแพลตฟอร์ม ใช้ร่วมทุกบริษัท |
| `core.organizations` | ตัวบริษัทเอง |
| `core.permissions` | รายชื่อสิทธิ์ของแพลตฟอร์ม ใช้ร่วมทุกบริษัท |
| `core.platform_settings` | ค่าตั้งของผู้ให้บริการระบบ ไม่ใช่ข้อมูลของบริษัทใด |
| `core.user_emoji_recent` | ค่าของผู้ใช้รายคน (ผู้ใช้สังกัดบริษัทเดียว) |
| `core.user_tour_progress` | ค่าของผู้ใช้รายคน (ผู้ใช้สังกัดบริษัทเดียว) |
| `workforce.schema_migrations` | ประวัติเวอร์ชันฐานข้อมูล ไม่มีข้อมูลบริษัท |
| `workforce.tenants` | ตัวบริษัทเองฝั่งระบบบุคคล |

## ตารางที่แยกผ่านตารางแม่
การผูกด้วย foreign key ไม่ได้กรองข้อมูลให้เอง โค้ดต้องกรองผ่านตารางแม่ทุกครั้ง

| ตาราง | ผ่าน |
|---|---|
| `company_files.file_share_links` | company_files.files |
| `company_files.file_versions` | company_files.files |
| `core.audit_logs` | core.users |
| `core.department_heads` | core.departments |
| `core.refresh_tokens` | core.users |
| `core.role_permissions` | core.roles |
| `core.user_roles` | core.roles |

## ตารางที่มีรหัสบริษัทเอง

| ตาราง | Row Level Security |
|---|---|
| `ads.ads_accounts` | ไม่เปิด (กรองในแอป) |
| `ads.ads_ad_group_daily` | ไม่เปิด (กรองในแอป) |
| `ads.ads_ad_groups` | ไม่เปิด (กรองในแอป) |
| `ads.ads_agent_settings` | ไม่เปิด (กรองในแอป) |
| `ads.ads_agent_tokens` | ไม่เปิด (กรองในแอป) |
| `ads.ads_ai_actions` | ไม่เปิด (กรองในแอป) |
| `ads.ads_ai_reports` | ไม่เปิด (กรองในแอป) |
| `ads.ads_analysis_settings` | ไม่เปิด (กรองในแอป) |
| `ads.ads_campaign_daily` | ไม่เปิด (กรองในแอป) |
| `ads.ads_campaigns` | ไม่เปิด (กรองในแอป) |
| `ads.ads_change_proposals` | ไม่เปิด (กรองในแอป) |
| `ads.ads_keyword_daily` | ไม่เปิด (กรองในแอป) |
| `ads.ads_kpi_benchmarks` | ไม่เปิด (กรองในแอป) |
| `ads.ads_search_term_daily` | ไม่เปิด (กรองในแอป) |
| `ads.ads_summaries` | ไม่เปิด (กรองในแอป) |
| `ads.ads_sync_logs` | ไม่เปิด (กรองในแอป) |
| `chat.album_items` | ไม่เปิด (กรองในแอป) |
| `chat.albums` | ไม่เปิด (กรองในแอป) |
| `chat.calls` | ไม่เปิด (กรองในแอป) |
| `chat.channel_members` | ไม่เปิด (กรองในแอป) |
| `chat.channels` | ไม่เปิด (กรองในแอป) |
| `chat.files` | ไม่เปิด (กรองในแอป) |
| `chat.keep_collections` | ไม่เปิด (กรองในแอป) |
| `chat.keep_items` | ไม่เปิด (กรองในแอป) |
| `chat.messages` | ไม่เปิด (กรองในแอป) |
| `chat.note_comments` | ไม่เปิด (กรองในแอป) |
| `chat.note_likes` | ไม่เปิด (กรองในแอป) |
| `chat.notes` | ไม่เปิด (กรองในแอป) |
| `chat.reactions` | ไม่เปิด (กรองในแอป) |
| `chat.read_states` | ไม่เปิด (กรองในแอป) |
| `chat.sticker_packs` | ไม่เปิด (กรองในแอป) |
| `chat.stickers` | ไม่เปิด (กรองในแอป) |
| `company_files.file_activity` | ไม่เปิด (กรองในแอป) |
| `company_files.files` | ไม่เปิด (กรองในแอป) |
| `company_files.folders` | ไม่เปิด (กรองในแอป) |
| `core.app_installs` | ไม่เปิด (กรองในแอป) |
| `core.billing_payments` | ไม่เปิด (กรองในแอป) |
| `core.commission_pools` | ไม่เปิด (กรองในแอป) |
| `core.commission_settings` | ไม่เปิด (กรองในแอป) |
| `core.data_changes` | ไม่เปิด (กรองในแอป) |
| `core.day_off_quota_settings` | ไม่เปิด (กรองในแอป) |
| `core.departments` | ไม่เปิด (กรองในแอป) |
| `core.document_counters` | ไม่เปิด (กรองในแอป) |
| `core.employee_day_off_quota_defaults` | ไม่เปิด (กรองในแอป) |
| `core.employee_day_off_quotas` | ไม่เปิด (กรองในแอป) |
| `core.example_items` | ไม่เปิด (กรองในแอป) |
| `core.intern_payments` | ไม่เปิด (กรองในแอป) |
| `core.notification_preferences` | ไม่เปิด (กรองในแอป) |
| `core.notifications` | ไม่เปิด (กรองในแอป) |
| `core.org_invitations` | ไม่เปิด (กรองในแอป) |
| `core.org_modules` | ไม่เปิด (กรองในแอป) |
| `core.ownership_transfers` | ไม่เปิด (กรองในแอป) |
| `core.performance_events` | ไม่เปิด (กรองในแอป) |
| `core.performance_settings` | ไม่เปิด (กรองในแอป) |
| `core.roles` | ไม่เปิด (กรองในแอป) |
| `core.search_vectors` | ไม่เปิด (กรองในแอป) |
| `core.security_settings` | ไม่เปิด (กรองในแอป) |
| `core.users` | ไม่เปิด (กรองในแอป) |
| `core.web_push_subscriptions` | ไม่เปิด (กรองในแอป) |
| `daily_worker.audit_events` | เปิด |
| `daily_worker.pay_rates` | เปิด |
| `daily_worker.payments` | เปิด |
| `daily_worker.settings` | เปิด |
| `daily_worker.time_edits` | เปิด |
| `maintenance.activity_logs` | ไม่เปิด (กรองในแอป) |
| `maintenance.assets` | ไม่เปิด (กรองในแอป) |
| `maintenance.contractor_history` | ไม่เปิด (กรองในแอป) |
| `maintenance.contractors` | ไม่เปิด (กรองในแอป) |
| `maintenance.equipment_returns` | ไม่เปิด (กรองในแอป) |
| `maintenance.expenses` | ไม่เปิด (กรองในแอป) |
| `maintenance.line_config` | ไม่เปิด (กรองในแอป) |
| `maintenance.line_notification_logs` | ไม่เปิด (กรองในแอป) |
| `maintenance.pm_schedules` | ไม่เปิด (กรองในแอป) |
| `maintenance.properties` | ไม่เปิด (กรองในแอป) |
| `maintenance.property_categories` | ไม่เปิด (กรองในแอป) |
| `maintenance.purchase_order_comments` | ไม่เปิด (กรองในแอป) |
| `maintenance.purchase_orders` | ไม่เปิด (กรองในแอป) |
| `maintenance.work_order_comments` | ไม่เปิด (กรองในแอป) |
| `maintenance.work_order_due_requests` | ไม่เปิด (กรองในแอป) |
| `maintenance.work_order_external_photos` | ไม่เปิด (กรองในแอป) |
| `maintenance.work_order_upload_links` | ไม่เปิด (กรองในแอป) |
| `maintenance.work_orders` | ไม่เปิด (กรองในแอป) |
| `report_task.boss_briefs` | ไม่เปิด (กรองในแอป) |
| `report_task.note_pages` | ไม่เปิด (กรองในแอป) |
| `report_task.note_sections` | ไม่เปิด (กรองในแอป) |
| `report_task.note_updates` | ไม่เปิด (กรองในแอป) |
| `report_task.note_versions` | ไม่เปิด (กรองในแอป) |
| `report_task.stores` | ไม่เปิด (กรองในแอป) |
| `report_task.task_collections` | ไม่เปิด (กรองในแอป) |
| `report_task.tasks` | ไม่เปิด (กรองในแอป) |
| `requests.events` | เปิด |
| `requests.payments` | เปิด |
| `requests.petty_cash_entries` | เปิด |
| `requests.petty_holders` | เปิด |
| `requests.petty_topups` | เปิด |
| `requests.repayments` | เปิด |
| `requests.requests` | เปิด |
| `requests.settings` | เปิด |
| `requests.vendors` | เปิด |
| `salary.companies` | เปิด |
| `salary.employee_items` | เปิด |
| `salary.events` | เปิด |
| `salary.items` | เปิด |
| `salary.profiles` | เปิด |
| `salary.rates` | เปิด |
| `salary.run_lines` | เปิด |
| `salary.runs` | เปิด |
| `salary.savings_entries` | เปิด |
| `salary.settings` | เปิด |
| `workforce.approval_actions` | เปิด |
| `workforce.approval_requests` | เปิด |
| `workforce.approval_steps` | เปิด |
| `workforce.attendance_exceptions` | เปิด |
| `workforce.attendance_policy_group_members` | เปิด |
| `workforce.attendance_policy_groups` | เปิด |
| `workforce.attendance_result_punches` | เปิด |
| `workforce.attendance_results` | เปิด |
| `workforce.audit_events` | เปิด |
| `workforce.bank_batch_items` | เปิด |
| `workforce.bank_batches` | เปิด |
| `workforce.bank_profiles` | เปิด |
| `workforce.biometric_deletion_jobs` | เปิด |
| `workforce.biometric_enrollments` | เปิด |
| `workforce.companies` | เปิด |
| `workforce.compensation_rates` | เปิด |
| `workforce.device_activation_tokens` | เปิด |
| `workforce.device_commands` | เปิด |
| `workforce.device_credentials` | เปิด |
| `workforce.device_heartbeats` | เปิด |
| `workforce.device_ingest_batches` | เปิด |
| `workforce.devices` | เปิด |
| `workforce.employment_assignments` | เปิด |
| `workforce.employment_pay_items` | เปิด |
| `workforce.employments` | เปิด |
| `workforce.export_jobs` | เปิด |
| `workforce.export_profiles` | เปิด |
| `workforce.holiday_calendars` | เปิด |
| `workforce.holiday_dates` | เปิด |
| `workforce.idempotency_keys` | ไม่เปิด (กรองในแอป) |
| `workforce.inbox_messages` | ไม่เปิด (กรองในแอป) |
| `workforce.jobs` | ไม่เปิด (กรองในแอป) |
| `workforce.leave_balance_ledger` | เปิด |
| `workforce.leave_month_allowances` | เปิด |
| `workforce.leave_person_grants` | เปิด |
| `workforce.leave_requests` | เปิด |
| `workforce.leave_types` | เปิด |
| `workforce.mobile_device_registrations` | เปิด |
| `workforce.mobile_risk_assessments` | เปิด |
| `workforce.org_units` | เปิด |
| `workforce.outbox_messages` | ไม่เปิด (กรองในแอป) |
| `workforce.outing_days` | เปิด |
| `workforce.overtime_requests` | เปิด |
| `workforce.pay_item_definitions` | เปิด |
| `workforce.pay_item_formulas` | เปิด |
| `workforce.payroll_employee_results` | เปิด |
| `workforce.payroll_input_snapshots` | เปิด |
| `workforce.payroll_line_calculation_traces` | เปิด |
| `workforce.payroll_lines` | เปิด |
| `workforce.payroll_periods` | เปิด |
| `workforce.payroll_runs` | เปิด |
| `workforce.payroll_snapshot_employments` | เปิด |
| `workforce.payroll_template_items` | เปิด |
| `workforce.payroll_templates` | เปิด |
| `workforce.payroll_ytd_ledger` | เปิด |
| `workforce.payslip_access_log` | เปิด |
| `workforce.payslip_documents` | เปิด |
| `workforce.people` | เปิด |
| `workforce.photo_checkin_sessions` | เปิด |
| `workforce.photo_evidence_objects` | เปิด |
| `workforce.positions` | เปิด |
| `workforce.principal_role_assignments` | เปิด |
| `workforce.principals` | เปิด |
| `workforce.raw_time_event_quarantine` | เปิด |
| `workforce.raw_time_events` | เปิด |
| `workforce.recurring_work_patterns` | เปิด |
| `workforce.role_permissions` | เปิด |
| `workforce.roles` | เปิด |
| `workforce.roster_periods` | เปิด |
| `workforce.shift_assignments` | เปิด |
| `workforce.shift_break_rules` | เปิด |
| `workforce.shift_definitions` | เปิด |
| `workforce.sites` | เปิด |
| `workforce.statutory_rule_sets` | เปิด |
| `workforce.storage_objects` | เปิด |
| `workforce.time_event_adjustments` | เปิด |
| `workforce.time_event_evidence` | เปิด |
| `workforce.timesheet_day_snapshots` | เปิด |
| `workforce.timesheet_periods` | เปิด |
| `workforce.timesheets` | เปิด |
| `workforce.work_policies` | เปิด |
