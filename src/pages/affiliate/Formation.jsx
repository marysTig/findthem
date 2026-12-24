import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardHeader, Icon } from '../../components.jsx'

const SECTIONS = [
  {
    title: 'مقدمة',
    body: [
      'التسويق بالعمولة يعني بيع المنتجات للعملاء وتحصيل عمولة عن كل عملية بيع.',
      'السعر الأساسي ثابت. يمكنك اختيار سعر البيع، ويجب أن يكون مساوياً أو أعلى من السعر الأساسي.',
      'العمولة = (سعر البيع − السعر الأساسي) × الكمية.',
      'التوصيل يدفعه العميل، ولا يدخل في العمولة.',
    ],
  },
  {
    title: 'كيف تبدأ',
    body: [
      '1. سجل دخولك إلى حسابك.',
      '2. افتح قائمة المنتجات.',
      '3. اختر منتجاً مناسباً لعميلك.',
      '4. حدد سعر البيع (يجب أن يكون مساوياً أو أعلى من السعر الأساسي).',
      '5. أدخل بيانات العميل (الاسم، رقم الهاتف).',
      '6. اختر الولاية والبلدية.',
      '7. اختر نوع التوصيل (مكتب أو منزل).',
      '8. أنشئ الطلب.',
      '9. تابع الطلب والعمولة.',
    ],
  },
  {
    title: 'خطوات البيع',
    body: [
      '• ابحث عن منتج.',
      '• اعرض تفاصيل المنتج.',
      '• انقر على "طلب لعميل".',
      '• أدخل الكمية وسعر البيع.',
      '• أدخل اسم العميل ورقم الهاتف.',
      '• اختر الولاية والبلدية.',
      '• اختر التوصيل (مكتب أو منزل).',
      '• أدخل العنوان إذا لزم.',
      '• تحقق من المجموع والعمولة.',
      '• أنشئ الطلب.',
    ],
  },
  {
    title: 'تحديد السعر والعمولة',
    body: [
      '• سعر البيع يجب أن يكون مساوياً أو أعلى من السعر الأساسي.',
      '• عمولتك = (سعر البيع − السعر الأساسي) × الكمية.',
      '• كلما زاد سعر البيع زادت العمولة، لكن حافظ على سعر منافس.',
      '• التوصيل يدفعه العميل، ولا يدخل في العمولة.',
    ],
  },
  {
    title: 'النشر والتسويق',
    body: [
      '• انشر منتجاتك في الجزائر.',
      '• استخدم Facebook Marketplace و Ouedkniss.',
      '• انشر عدة منتجات لزيادة فرص البيع.',
      '• كرر النشر بانتظام.',
      '• أجب على الرسائل والتعليقات بسرعة.',
    ],
  },
  {
    title: 'إيجاد العملاء',
    body: [
      '• استخدم المنصة للعثور على العملاء.',
      '• تواصل مع العملاء.',
      '• اعرض المنتج.',
      '• أجب على أسئلة.',
      '• بناء الثقة يزيد المبيعات.',
    ],
  },
  {
    title: 'التوصيل',
    body: [
      '• اختر نوع التوصيل: مكتب أو منزل.',
      '• رسوم التوصيل تختلف حسب الولاية.',
      '• تحقق من توفر التوصيل في الولاية.',
      '• أدخل العنوان بدقة.',
      '• تأكد من رقم هاتف العميل.',
    ],
  },
  {
    title: 'تتبع الطلبات والعمولات',
    body: [
      '• افتح "طلباتي".',
      '• حالات الطلب: جديدة، مؤكدة، مشحونة، مسلمة، ملغاة، مرتجعة.',
      '• حالات العمولة: قيد الانتظار، مُعتمدة، ملغاة.',
      '• يمكن إلغاء الطلب فقط إذا كانت حالته "جديدة".',
      '• صدّر السجلات للمتابعة.',
    ],
  },
  {
    title: 'نصائح',
    body: [
      '• لا تبالغ في السعر.',
      '• تحقق من توفر التوصيل.',
      '• تواصل مع العميل لتأكيد الطلب.',
      '• احتفظ بسجل للعمولات.',
      '• كن شفافاً مع العميل بخصوص السعر والتوصيل.',
    ],
  },
  {
    title: 'أسئلة شائعة',
    body: [
      'س: هل يمكنني البيع بالسعر الأساسي؟ ج: نعم، العمولة = صفر.',
      'س: من يدفع التوصيل؟ ج: العميل.',
      'س: متى أحصل على العمولة؟ ج: عند التسليم.',
      'س: ماذا إذا تم الإلغاء أو الإرجاع؟ ج: العمولة ملغاة.',
      'س: هل يمكنني تغيير حالة الطلب؟ ج: الإدارة فقط.',
    ],
  },
]

export default function AffiliateFormation() {
  const [opened, setOpened] = useState({})
  return (
    <div className="page stack gap-20" dir="rtl" style={{ textAlign: 'right' }}>
      <header className="page-head">
        <div>
          <span className="eyebrow">التسويق بالعمولة</span>
          <h1>تدريب التسويق بالعمولة</h1>
          <p className="muted">
            تدريب عام للمستخدمين: كيف تبيع المنتجات وتحصل على عمولة. لا يحتوي على مهام الإدارة.
          </p>
        </div>
        <div className="row gap-8">
          <Link to="/app/affiliate" className="btn btn-secondary">
            <Icon name="globe" size={16} /> قائمة المنتجات
          </Link>
          <Link to="/app/affiliate/orders" className="btn btn-primary">
            <Icon name="list" size={16} /> طلباتي
          </Link>
        </div>
      </header>

      <Card>
        <CardHeader title="مخطط العملية" subtitle="مخطط العملية" />
        <div
          className="stack gap-8"
          style={{
            alignItems: 'center',
            padding: '8px 0',
          }}
        >
          {[
            'اختيار منتج (أو عدة)',
            'تحديد سعر البيع',
            'نشر المنتج',
            'نشر على Facebook Marketplace و Ouedkniss',
            'نشر عدة منتجات',
            'إيجاد عميل',
            'إنشاء طلب',
            'التوصيل',
            'تحصيل عمولة',
          ].map((label, index, arr) => (
            <div key={label} style={{ textAlign: 'center' }}>
              <div
                style={{
                  padding: '10px 14px',
                  border: '1px solid #d1d5db',
                  borderRadius: 8,
                  background: '#f9fafb',
                  color: '#111827',
                  fontWeight: 600,
                  fontSize: 14,
                  whiteSpace: 'nowrap',
                  display: 'inline-block',
                }}
              >
                {label}
              </div>
              {index < arr.length - 1 ? (
                <div style={{ fontSize: 18, color: '#6b7280', lineHeight: 1 }}>↓</div>
              ) : null}
            </div>
          ))}
        </div>
        <p className="small muted" style={{ margin: '8px 0 0', textAlign: 'center', lineHeight: 1.8 }}>
          عمولتك = (سعر البيع − السعر الأساسي) × الكمية. التوصيل يدفعه العميل.
        </p>
      </Card>

      <Card>
        <CardHeader title="محتويات التدريب" subtitle="محتويات التدريب" />
        <ul className="stack gap-8" style={{ margin: 0, paddingRight: 18, lineHeight: 1.9 }}>
          {SECTIONS.map((s) => (
            <li key={s.title}>
              <strong>{s.title}</strong>
            </li>
          ))}
        </ul>
      </Card>

      {SECTIONS.map((s) => (
        <Card key={s.title}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <strong>{s.title}</strong>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setOpened((prev) => ({ ...prev, [s.title]: !prev[s.title] }))}
            >
              {opened[s.title] ? 'إخفاء' : 'اضغط للعرض'}
            </button>
          </div>
          {opened[s.title] ? (
            <div className="stack gap-8" style={{ marginTop: 12 }}>
              {s.body.map((line, i) => (
                <p key={i} className="small" style={{ margin: 0, lineHeight: 1.9, whiteSpace: 'pre-wrap' }}>
                  {line}
                </p>
              ))}
            </div>
          ) : null}
        </Card>
      ))}

      <Card>
        <CardHeader title="ملاحظة" subtitle="ملاحظة" />
        <p className="small muted" style={{ margin: 0, lineHeight: 1.9 }}>
          هذا التدريب عام للمستخدمين. للأسئلة، تواصل مع الإدارة.
        </p>
      </Card>
    </div>
  )
}