import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { createFirstAdmin } from '../src/auth/first-admin-setup.mjs';
import { createPostgresTransactionAdapter } from '../src/db/postgres-transaction-adapter.mjs';

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: 55432,
  user: 'madar_v3_test',
  database: 'madar_v3_app',
  ssl: false
});

async function main() {
  const db = createPostgresTransactionAdapter(pool);

  // 1. Ensure first admin exists
  const existingUsers = await pool.query('SELECT id, login FROM users ORDER BY created_at ASC LIMIT 1');
  let adminUserId;
  if (existingUsers.rows.length === 0) {
    const created = await createFirstAdmin(db, {
      login: 'admin',
      password: 'MadarV3@2026!',
      passwordConfirmation: 'MadarV3@2026!',
      installationId: 'madar-v3-initial-web-admin'
    });
    adminUserId = created.userId || created.admin?.id || created.user?.id;
    console.log('Created admin user: admin / MadarV3@2026!');
  } else {
    adminUserId = existingUsers.rows[0].id;
    console.log('Using existing user:', existingUsers.rows[0].login);
  }

  // Check if already seeded
  const existingClients = await pool.query("SELECT count(*)::int AS cnt FROM clients");
  if (existingClients.rows[0].cnt > 0) {
    console.log('madar_v3_app already has data. Skipping duplicate seed.');
    await pool.end();
    return;
  }

  const now = new Date();
  const month = now.toISOString().slice(0, 7);

  await db.transaction(async (tx) => {
    // 2. Departments & Employees
    const deptMaint = randomUUID();
    const deptWorkshop = randomUUID();
    const deptFinance = randomUUID();
    await tx.query(`
      INSERT INTO departments (id, code, name, status, created_at, updated_at) VALUES
      ($1, 'DEP-MNT', 'الصيانة الميدانية', 'active', NOW(), NOW()),
      ($2, 'DEP-WRK', 'ورشة التصنيع والقص', 'active', NOW(), NOW()),
      ($3, 'DEP-FIN', 'المبيعات والمالية', 'active', NOW(), NOW())
    `, [deptMaint, deptWorkshop, deptFinance]);

    const empRep1 = randomUUID();
    const empRep2 = randomUUID();
    const empTech1 = randomUUID();
    const empTech2 = randomUUID();
    const empFin = randomUUID();
    await tx.query(`
      INSERT INTO employees (id, department_id, employee_code, full_name, start_date, status, created_at, updated_at) VALUES
      ($1, $6, 'EMP-101', 'أحمد محمود حسن', '2024-03-01', 'active', NOW(), NOW()),
      ($2, $6, 'EMP-102', 'محمد سعيد إبراهيم', '2024-06-15', 'active', NOW(), NOW()),
      ($3, $7, 'EMP-201', 'كريم عادل فؤاد', '2023-11-01', 'active', NOW(), NOW()),
      ($4, $7, 'EMP-202', 'يوسف طارق علي', '2025-01-10', 'active', NOW(), NOW()),
      ($5, $8, 'EMP-301', 'سارة حسن كامل', '2024-01-01', 'active', NOW(), NOW())
    `, [empRep1, empRep2, empTech1, empTech2, empFin, deptMaint, deptWorkshop, deptFinance]);

    await tx.query(`
      INSERT INTO salary_history (id, employee_id, effective_month, basic_piasters, approved_by, created_at) VALUES
      ($1, $6, $11, 850000, $12, NOW()),
      ($2, $7, $11, 780000, $12, NOW()),
      ($3, $8, $11, 920000, $12, NOW()),
      ($4, $9, $11, 750000, $12, NOW()),
      ($5, $10, $11, 1100000, $12, NOW())
    `, [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), empRep1, empRep2, empTech1, empTech2, empFin, month, adminUserId]);

    // 3. Clients, Areas, Sites, Machines
    const clientCib = randomUUID();
    const clientNbe = randomUUID();
    const clientBm = randomUUID();
    await tx.query(`
      INSERT INTO clients (id, client_code, name, name_ar, name_en, contact_name, phone, email, address, status, created_at, updated_at) VALUES
      ($1, 'CIB-EG', 'CIB Egypt', 'البنك التجاري الدولي CIB', 'Commercial International Bank', 'م. طارق المنشاوي', '01001234567', 'atm-ops@cib.example.eg', 'القرية الذكية - الجيزة', 'active', NOW(), NOW()),
      ($2, 'NBE-EG', 'National Bank of Egypt', 'البنك الأهلي المصري', 'National Bank of Egypt', 'أ. حسام الدين', '01098765432', 'facilities@nbe.example.eg', 'كورنيش النيل - القاهرة', 'active', NOW(), NOW()),
      ($3, 'BM-EG', 'Banque Misr', 'بنك مصر', 'Banque Misr', 'م. شريف نبيل', '01122334455', 'branch-tech@bm.example.eg', 'شارع محمد فريد - وسط البلد', 'active', NOW(), NOW())
    `, [clientCib, clientNbe, clientBm]);

    const areaMaadi = randomUUID();
    const areaNasr = randomUUID();
    const areaMohandeseen = randomUUID();
    const areaTagamoa = randomUUID();
    await tx.query(`
      INSERT INTO areas (id, client_id, name, normalized_name, status, created_at, updated_at) VALUES
      ($1, $5, 'المعادي', 'المعادي', 'active', NOW(), NOW()),
      ($2, $5, 'مدينة نصر', 'مدينة نصر', 'active', NOW(), NOW()),
      ($3, $6, 'المهندسين', 'المهندسين', 'active', NOW(), NOW()),
      ($4, $7, 'التجمع الخامس', 'التجمع الخامس', 'active', NOW(), NOW())
    `, [areaMaadi, areaNasr, areaMohandeseen, areaTagamoa, clientCib, clientNbe, clientBm]);

    const site1 = randomUUID();
    const site2 = randomUUID();
    const site3 = randomUUID();
    const site4 = randomUUID();
    await tx.query(`
      INSERT INTO sites (id, area_id, name, latitude, longitude, address, created_at, updated_at) VALUES
      ($1, $5, 'فرع المعادي الرئيسي - شارع 9', 29.960200, 31.256900, 'شارع 9 المعادي، القاهرة', NOW(), NOW()),
      ($2, $6, 'سيتي ستارز - البوابة الرئيسية', 30.073100, 31.345800, 'شارع عمر بن الخطاب، مدينة نصر', NOW(), NOW()),
      ($3, $7, 'ميدان لبنان - فرع المهندسين', 30.056100, 31.200100, 'ميدان لبنان، الجيزة', NOW(), NOW()),
      ($4, $8, 'كايرو فيستيفال سيتي - التجمع', 30.028500, 31.408700, 'الطريق الدائري، التجمع الخامس', NOW(), NOW())
    `, [site1, site2, site3, site4, areaMaadi, areaNasr, areaMohandeseen, areaTagamoa]);

    const machines = [
      { id: randomUUID(), client: clientCib, site: site1, code: 'ATM-CIB-101', name: 'ماكينة صراف آلي المعادي 1', lat: 29.96021, lon: 31.25692 },
      { id: randomUUID(), client: clientCib, site: site1, code: 'ATM-CIB-102', name: 'ماكينة صراف آلي المعادي 2', lat: 29.96030, lon: 31.25705 },
      { id: randomUUID(), client: clientCib, site: site2, code: 'ATM-CIB-201', name: 'ماكينة سيتي ستارز - بوابة 1', lat: 30.07315, lon: 31.34585 },
      { id: randomUUID(), client: clientCib, site: site2, code: 'ATM-CIB-202', name: 'ماكينة سيتي ستارز - بوابة 3', lat: 30.07340, lon: 31.34610 },
      { id: randomUUID(), client: clientNbe, site: site3, code: 'ATM-NBE-301', name: 'صراف الأهلي - ميدان لبنان', lat: 30.05612, lon: 31.20015 },
      { id: randomUUID(), client: clientBm, site: site4, code: 'ATM-BM-401', name: 'صراف بنك مصر - كايرو فيستيفال', lat: 30.02852, lon: 31.40872 }
    ];
    for (const m of machines) {
      await tx.query(`
        INSERT INTO machines (id, client_id, site_id, code, name_ar, name_en, status, latitude, longitude, effective_month, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $4, 'active', $6, $7, $8, NOW(), NOW())
      `, [m.id, m.client, m.site, m.code, m.name, m.lat, m.lon, month]);
    }

    // 4. Maintenance Cycle, Order, Cards, Visits, Reviews, Machine Change Request
    const cycleId = randomUUID();
    await tx.query(`
      INSERT INTO maintenance_cycles (id, client_id, month, status, created_at, created_by)
      VALUES ($1, $2, $3, 'in_progress', NOW(), $4)
    `, [cycleId, clientCib, month, adminUserId]);

    const maintOrderId = randomUUID();
    await tx.query(`
      INSERT INTO maintenance_orders (id, cycle_id, status, opened_at, created_at, created_by)
      VALUES ($1, $2, 'in_progress', NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days', $3)
    `, [maintOrderId, cycleId, adminUserId]);

    const cardIds = [];
    for (let i = 0; i < 4; i++) {
      const cid = randomUUID();
      cardIds.push(cid);
      const st = i < 2 ? 'completed' : i === 2 ? 'visited' : 'assigned';
      await tx.query(`
        INSERT INTO maintenance_cards (id, order_id, machine_id, status, permit_required, created_at, updated_at)
        VALUES ($1, $2, $3, $4, false, NOW() - INTERVAL '2 days', NOW())
      `, [cid, maintOrderId, machines[i].id, st]);
    }

    const visit1 = randomUUID();
    const visit2 = randomUUID();
    await tx.query(`
      INSERT INTO visits (id, card_id, rep_employee_id, started_at, ended_at, outcome, public_reason, private_note, source_operation_id, created_at) VALUES
      ($1, $3, $5, NOW() - INTERVAL '1 day', NOW() - INTERVAL '23 hours', 'completed', 'تنظيف دوري واستبدال واجهة الإضاءة', 'تم فحص الكابلات الداخلية', $7, NOW()),
      ($2, $4, $6, NOW() - INTERVAL '5 hours', NOW() - INTERVAL '4 hours', 'completed', 'صيانة وقائية وتلميع الكابينة', 'تحتاج متابعة قفل الباب الشهر القادم', $8, NOW())
    `, [visit1, visit2, cardIds[0], cardIds[2], empRep1, empRep2, randomUUID(), randomUUID()]);

    await tx.query(`
      INSERT INTO visit_reviews (id, visit_id, reviewer_id, decision, reason, reviewed_at, operation_id)
      VALUES ($1, $2, $3, 'approved', 'صور قبل وبعد واضحة ومطابقة للمواصفات', NOW() - INTERVAL '20 hours', $4)
    `, [randomUUID(), visit1, adminUserId, randomUUID()]);

    await tx.query(`
      INSERT INTO machine_change_requests (id, machine_id, requester_id, requested_fields, status, created_at)
      VALUES ($1, $2, $3, '{"name_ar":"ماكينة سيتي ستارز - بوابة 1 (محدث)","geofence_radius_meters":75}'::jsonb, 'pending', NOW() - INTERVAL '3 hours')
    `, [randomUUID(), machines[2].id, adminUserId]);

    // 5. Rep device, Duty session, Tracking alerts
    const repDeviceId = randomUUID();
    await tx.query(`
      INSERT INTO devices (id, owner_user_id, app_code, platform, installation_id, status, approved_by, approved_at, created_at)
      VALUES ($1, $2, 'rep-android', 'android', 'rep-samsung-a54-01', 'approved', $2, NOW(), NOW())
    `, [repDeviceId, adminUserId]);

    const duty1 = randomUUID();
    await tx.query(`
      INSERT INTO duty_sessions (id, employee_id, device_id, started_at, status, start_event_id)
      VALUES ($1, $2, $3, NOW() - INTERVAL '4 hours', 'open', $4)
    `, [duty1, empRep1, repDeviceId, randomUUID()]);

    await tx.query(`
      INSERT INTO tracking_alerts (id, duty_session_id, alert_kind, severity, detected_at, state)
      VALUES ($1, $2, 'stationary_gap', 'info', NOW() - INTERVAL '90 minutes', 'open')
    `, [randomUUID(), duty1]);

    // 6. Warehouses, Materials, Purchases, Receipts
    const whMaint = randomUUID();
    const whWorkshop = randomUUID();
    await tx.query(`
      INSERT INTO warehouses (id, code, name, kind) VALUES
      ($1, 'WH-MNT', 'مخزن خامات الصيانة الرئيسي', 'maintenance_stock'),
      ($2, 'WH-WRK', 'مخزن ألواح الورشة', 'workshop_material')
    `, [whMaint, whWorkshop]);

    const matAcrylic = randomUUID();
    const matAcrylBlack = randomUUID();
    const matLed = randomUUID();
    await tx.query(`
      INSERT INTO materials (id, code, name, unit, width, length, thickness, orientation, status, created_at, updated_at) VALUES
      ($1, 'MAT-ACR-W3', 'لوح أكريليك أبيض 3 مم (122×244 سم)', 'sheet', 1220, 2440, 3, 'none', 'active', NOW(), NOW()),
      ($2, 'MAT-ACR-B5', 'لوح أكريليك أسود 5 مم (122×244 سم)', 'sheet', 1220, 2440, 5, 'none', 'active', NOW(), NOW()),
      ($3, 'MAT-LED-12V', 'شريط إضاءة LED 12V مقاوم للماء', 'meter', NULL, NULL, NULL, 'none', 'active', NOW(), NOW())
    `, [matAcrylic, matAcrylBlack, matLed]);

    const pur1 = randomUUID();
    await tx.query(`
      INSERT INTO purchases (id, supplier_name, purchased_at, total_piasters, payment_method, warehouse_id, paid_from, status, operation_id, created_by, created_at)
      VALUES ($1, 'شركة النور للخامات والإكريليك', NOW() - INTERVAL '5 days', 1450000, 'cash', $2, 'treasury', 'received', $3, $4, NOW())
    `, [pur1, whWorkshop, randomUUID(), adminUserId]);

    await tx.query(`
      INSERT INTO purchase_lines (id, purchase_id, material_id, quantity, unit, unit_cost_piasters, display_position) VALUES
      ($1, $3, $4, 10, 'sheet', 95000, 0),
      ($2, $3, $5, 5, 'sheet', 100000, 1)
    `, [randomUUID(), randomUUID(), pur1, matAcrylic, matAcrylBlack]);

    await tx.query(`
      INSERT INTO goods_receipts (id, purchase_id, warehouse_id, received_at, received_by, operation_id, status)
      VALUES ($1, $2, $3, NOW() - INTERVAL '5 days', $4, $5, 'posted')
    `, [randomUUID(), pur1, whWorkshop, adminUserId, randomUUID()]);

    await tx.query(`
      INSERT INTO workshop_material_purchases (id, material_id, quantity, unit, total_piasters, unit_cost_piasters, purchased_at, paid_from, status, operation_id, created_by, created_at)
      VALUES ($1, $2, 20, 'meter', 180000, 9000, NOW() - INTERVAL '3 days', 'treasury', 'posted', $3, $4, NOW())
    `, [randomUUID(), matLed, randomUUID(), adminUserId]);

    // 7. Chart of Accounts, Period, Balanced Journal Entries, Treasury
    const accCash = randomUUID();
    const accAr = randomUUID();
    const accRev = randomUUID();
    const accExp = randomUUID();
    await tx.query(`
      INSERT INTO accounts (id, code, name, account_type, active, system_key, created_at) VALUES
      ($1, '1010', 'الخزينة الرئيسية', 'asset', true, 'cash_main', NOW()),
      ($2, '1210', 'حسابات العملاء (الذمم المدينة)', 'asset', true, 'accounts_receivable', NOW()),
      ($3, '4010', 'إيرادات الصيانة والورشة', 'revenue', true, 'sales_revenue', NOW()),
      ($4, '5010', 'مصروفات خامات وتشغيل', 'expense', true, 'operating_expense', NOW())
    `, [accCash, accAr, accRev, accExp]);

    const periodId = randomUUID();
    await tx.query(`
      INSERT INTO accounting_periods (id, month, status, created_at)
      VALUES ($1, $2, 'open', NOW())
    `, [periodId, month]);

    const je1 = randomUUID();
    await tx.query(`
      INSERT INTO journal_entries (id, period_id, source_type, source_id, event_id, status, occurred_at, posted_at, posted_by, description)
      VALUES ($1, $2, 'sales_invoice', $3, $4, 'posted', NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days', $5, 'إثبات فاتورة صيانة وتجهيز كابينة CIB')
    `, [je1, periodId, randomUUID(), randomUUID(), adminUserId]);
    await tx.query(`
      INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_piasters, credit_piasters, description) VALUES
      ($1, $3, $4, 2850000, 0, 'استحقاق فاتورة عميل CIB'),
      ($2, $3, $5, 0, 2850000, 'إيراد صيانة وتجهيز')
    `, [randomUUID(), randomUUID(), je1, accAr, accRev]);

    await tx.query(`
      INSERT INTO treasury_entries (id, direction, kind, amount_piasters, source_type, source_id, operation_id, occurred_at, posted_by, status) VALUES
      ($1, 'in', 'customer_receipt', 2000000, 'payment', $4, $5, NOW() - INTERVAL '1 day', $6, 'posted'),
      ($2, 'out', 'purchase_cash', 1450000, 'purchase', $3, $7, NOW() - INTERVAL '5 days', $6, 'posted')
    `, [randomUUID(), randomUUID(), pur1, randomUUID(), randomUUID(), adminUserId, randomUUID()]);

    // 8. Quotations, Workshop Orders, Stage Logs, Work Sessions
    const quote1 = randomUUID();
    const qv1 = randomUUID();
    await tx.query(`
      INSERT INTO quotations (id, client_id, display_number, status, created_by, created_at)
      VALUES ($1, $2, 'QT-2026-0014', 'converted', $3, NOW() - INTERVAL '4 days')
    `, [quote1, clientCib, adminUserId]);
    await tx.query(`
      INSERT INTO quote_versions (id, quotation_id, version, status, chosen_multiplier, created_at, created_by)
      VALUES ($1, $2, 1, 'approved', 1.350000, NOW() - INTERVAL '4 days', $3)
    `, [qv1, quote1, adminUserId]);

    const wo1 = randomUUID();
    await tx.query(`
      INSERT INTO workshop_orders (id, approved_quote_version_id, responsible_employee_id, display_number, status, accepted_scope, approved_at, created_by)
      VALUES ($1, $2, $3, 'WO-2026-0014', 'in_progress', '{"notes":"تصنيع 4 واجهات أكريليك مضيئة لماكينات المعادي"}'::jsonb, NOW() - INTERVAL '3 days', $4)
    `, [wo1, qv1, empTech1, adminUserId]);

    await tx.query(`
      INSERT INTO stage_logs (id, workshop_order_id, employee_id, stage_name, action, occurred_at, notes, operation_id) VALUES
      ($1, $3, $4, 'تجهيز التصميم والقص', 'completed', NOW() - INTERVAL '2 days', 'تم قص الألواح بدقة 3 مم', $5),
      ($2, $3, $4, 'تركيب الإضاءة والتجميع', 'started', NOW() - INTERVAL '1 day', 'جاري تركيب شرائط LED 12V', $6)
    `, [randomUUID(), randomUUID(), wo1, empTech1, randomUUID(), randomUUID()]);

    await tx.query(`
      INSERT INTO work_sessions (id, workshop_order_id, employee_id, started_at, ended_at, status, operation_id)
      VALUES ($1, $2, $3, NOW() - INTERVAL '6 hours', NOW() - INTERVAL '2 hours', 'ended', $4)
    `, [randomUUID(), wo1, empTech1, randomUUID()]);

    // 9. Invoices
    const inv1 = randomUUID();
    await tx.query(`
      INSERT INTO invoices (id, document_number, kind, client_id, status, currency, subtotal_piasters, discount_piasters, tax_piasters, total_piasters, due_date, created_at, created_by, issued_at, issued_by)
      VALUES ($1, 'INV-2026-0001', 'sales', $2, 'partially_paid', 'EGP', 2500000, 0, 350000, 2850000, (NOW() + INTERVAL '15 days')::date, NOW() - INTERVAL '2 days', $3, NOW() - INTERVAL '2 days', $3)
    `, [inv1, clientCib, adminUserId]);
    await tx.query(`
      INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price_piasters, line_total_piasters, tax_rate, display_position)
      VALUES ($1, $2, 'تصنيع وتوريد واجهات صراف آلي CIB - المعادي', 4, 625000, 2500000, 0.14, 0)
    `, [randomUUID(), inv1]);

    // 10. Payroll Run & Adjustments
    const prId = randomUUID();
    await tx.query(`
      INSERT INTO payroll_runs (id, operation_id, month, status, prepared_by, prepared_at, created_at)
      VALUES ($1, $2, $3, 'prepared', $4, NOW(), NOW())
    `, [prId, randomUUID(), month, adminUserId]);
    await tx.query(`
      INSERT INTO payroll_lines (id, payroll_run_id, employee_id, basic_piasters, additions_piasters, deductions_piasters, advance_piasters, net_piasters, snapshot) VALUES
      ($1, $4, $5, 850000, 60000, 0, 0, 910000, '{"note":"يشمل إضافي صيانة المعادي"}'::jsonb),
      ($2, $4, $6, 920000, 80000, 0, 0, 1000000, '{"note":"يشمل وردية إضافية بالورشة"}'::jsonb),
      ($3, $4, $7, 1100000, 0, 0, 0, 1100000, '{}'::jsonb)
    `, [randomUUID(), randomUUID(), randomUUID(), prId, empRep1, empTech1, empFin]);

    await tx.query(`
      INSERT INTO payroll_adjustments (id, employee_id, adjustment_date, kind, amount_piasters, hours, reason, operation_id, created_by, created_at) VALUES
      ($1, $3, CURRENT_DATE - 1, 'overtime', 60000, 4, 'وردية صيانة مسائية - فرع المعادي', $5, $6, NOW()),
      ($2, $4, CURRENT_DATE - 2, 'overtime', 80000, 5, 'تسليم عاجل لأمر الورشة WO-2026-0014', $7, $6, NOW())
    `, [randomUUID(), randomUUID(), empRep1, empTech1, randomUUID(), adminUserId, randomUUID()]);

    // 11. Notifications, Operations Events, Settings, Incident Reports
    await tx.query(`
      INSERT INTO notifications (id, recipient_user_id, app_code, event_type, payload, created_at) VALUES
      ($1, $3, 'web', 'visit.submitted', '{"machine":"ATM-CIB-101","rep":"أحمد محمود حسن"}'::jsonb, NOW() - INTERVAL '2 hours'),
      ($2, NULL, 'web', 'machine.change_requested', '{"machine":"ATM-CIB-201","field":"name_ar"}'::jsonb, NOW() - INTERVAL '3 hours')
    `, [randomUUID(), randomUUID(), adminUserId]);

    await tx.query(`
      INSERT INTO operations_events (event_id, event_type, payload, occurred_at, created_by) VALUES
      ($1, 'invoice.issued', '{"documentNumber":"INV-2026-0001","client":"CIB"}'::jsonb, NOW() - INTERVAL '2 days', $3),
      ($2, 'workshop.order.started', '{"displayNumber":"WO-2026-0014"}'::jsonb, NOW() - INTERVAL '1 day', $3)
    `, [randomUUID(), randomUUID(), adminUserId]);

    await tx.query(`
      INSERT INTO settings (id, scope, setting_key, value, updated_by, updated_at) VALUES
      ($1, 'company', 'name_ar', '"شركة مدار للتجهيزات والصيانة"'::jsonb, $4, NOW()),
      ($2, 'company', 'working_hours', '{"start":"09:00","end":"17:00"}'::jsonb, $4, NOW()),
      ($3, 'finance', 'default_vat_rate', '0.14'::jsonb, $4, NOW())
    `, [randomUUID(), randomUUID(), randomUUID(), adminUserId]);

    await tx.query(`
      INSERT INTO incident_reports (id, report_uuid, reporter_user_id, category, severity, description, screen_name, app_version, status, created_at, updated_at)
      VALUES ($1, $2, $3, 'field_gps', 'low', 'تأخر التقاط إشارة GPS داخل مول سيتي ستارز وتم الحفظ التلقائي بنجاح', 'visit-capture', '3.0.0-rc.0', 'resolved', NOW() - INTERVAL '1 day', NOW())
    `, [randomUUID(), randomUUID(), adminUserId]);
  });

  console.log('Successfully seeded realistic operational dataset into madar_v3_app!');
  await pool.end();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exitCode = 1;
});
