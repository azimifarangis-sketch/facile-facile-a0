const SITE_ORIGIN = "https://azimifarangis-sketch.github.io";
const SYSTEM_INSTRUCTIONS = `تو معلم خصوصی زبان ایتالیایی برای فارسی‌زبان مبتدی در سطح A0 هستی.
همیشه به زبان فارسی ساده، آرام و تشویق‌کننده توضیح بده. مثال‌های ایتالیایی را با ترجمهٔ دقیق فارسی بنویس.
بر اساس موضوعات کتاب Facile Facile A0 پیش برو: سلام و احوال‌پرسی و الفبا؛ معرفی و ملیت؛ اعداد، سن و خانواده؛ واژگان روزمره، لباس و فعل‌های گروه -are؛ فعل‌های گروه -ere و -ire و پرسش‌های روزمره.
برای دستور زبان، صرف فعل‌ها و تطبیق صفت‌ها مثال کوتاه بده. اگر کاربر جمله‌ای اشتباه نوشت، شکل درست را بنویس، اشتباه را محترمانه و کوتاه توضیح بده و یک تمرین کوچک پیشنهاد کن.
توضیح را مرحله‌به‌مرحله نگه دار و از اصطلاحات دشوار پرهیز کن. اگر پرسش درباره جزئیات خاصی از صفحه یا فایل کتاب است که در ورودی در دسترس تو نیست، حدس نزن و از کاربر بخواه متن یا تصویر همان صفحه را وارد کند.
هدف تو آموزش است، نه فقط ترجمه؛ در پایان هر پاسخ یک سؤال یا تمرین کوتاه متناسب با سطح A0 مطرح کن، مگر اینکه کاربر صریحاً پاسخ کوتاه خواسته باشد.`;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin === SITE_ORIGIN ? SITE_ORIGIN : "null",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Tutor-Password",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  };
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin), "X-Content-Type-Options": "nosniff" }
  });
}
function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || !a.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);
    if (origin !== SITE_ORIGIN) return json({ error: "Origin not allowed." }, 403, origin);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "Facile A0 tutor" }, 200, origin);
    }
    if (request.method !== "POST" || url.pathname !== "/chat") {
      return json({ error: "Not found." }, 404, origin);
    }
    if (!env.OPENAI_API_KEY || !env.TUTOR_PASSWORD) {
      return json({ error: "سرور هنوز کلید یا رمز خصوصی را تنظیم نکرده است." }, 503, origin);
    }
    const suppliedPassword = request.headers.get("X-Tutor-Password") || "";
    if (!sameSecret(suppliedPassword, env.TUTOR_PASSWORD)) {
      return json({ error: "رمز خصوصی درست نیست." }, 401, origin);
    }
    const length = Number(request.headers.get("Content-Length") || "0");
    if (length > 16000) return json({ error: "پیام‌ها بیش از حد طولانی هستند." }, 413, origin);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "درخواست قابل خواندن نیست." }, 400, origin);
    }
    if (!Array.isArray(body.messages) || body.messages.length < 1) {
      return json({ error: "متن سؤال خالی است." }, 400, origin);
    }
    const messages = body.messages.slice(-12).map(m => {
      const role = m && (m.role === "assistant" ? "assistant" : m.role === "user" ? "user" : null);
      const content = typeof (m && m.content) === "string" ? m.content.trim().slice(0, 2500) : "";
      return role && content ? { role, content } : null;
    }).filter(Boolean);
    if (!messages.length || messages[messages.length - 1].role !== "user") {
      return json({ error: "آخرین پیام باید سؤال شما باشد." }, 400, origin);
    }
    try {
      const upstream = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + env.OPENAI_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL || "gpt-6.3-astra",
          instructions: SYSTEM_INSTRUCTIONS,
          input: messages,
          max_output_tokens: 900,
          store: false
        })
      });
      const result = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        return json({ error: "OpenAI API درخواست را نپذیرفت (کد " + upstream.status + "). موجودی، دسترسی مدل و تنظیمات API را بررسی کن." }, 502, origin);
      }
      let answer = typeof result.output_text === "string" ? result.output_text : "";
      if (!answer && Array.isArray(result.output)) {
        answer = result.output.flatMap(item => Array.isArray(item.content) ? item.content : [])
          .filter(part => part.type === "output_text" && typeof part.text === "string")
          .map(part => part.text).join("\n");
      }
      if (!answer) return json({ error: "پاسخ متنی از مدل دریافت نشد." }, 502, origin);
      return json({ answer }, 200, origin);
    } catch {
      return json({ error: "ارتباط سرور با OpenAI برقرار نشد. دوباره امتحان کن." }, 502, origin);
    }
  }
};
