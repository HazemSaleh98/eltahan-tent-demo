/* ============================================================
   الطحان للتند — مساعد المبيعات (شات الموقع)
   شات عربي RTL بياخد الطلب كامل وبيطلع إيميل منظم للمالك.
   المنطق كله محلي (من غير أي API). لو حبيت توصّل موديل حقيقي
   حط رابط الـ Worker في settings.endpoint جوه business-data.js.
   ============================================================ */
(function () {
  "use strict";

  var DATA = window.TAHAN_DATA || {};
  var BRAND = DATA.brand || {};
  var PLACES = DATA.places || {};
  var COLORS = DATA.colors || [];
  var AREAS = DATA.areas || [];
  var SETTINGS = DATA.settings || {};
  var CFG = Object.assign({ endpoint: "", speed: 1 }, SETTINGS, window.TAHAN_AGENT_CONFIG || {});
  if (/[?&]fast=1/.test(location.search)) CFG.speed = 0.05;

  /* ---------------- أدوات نص عربي ---------------- */
  function norm(s) {
    return String(s == null ? "" : s)
      .replace(/[\u0617-\u061A\u064B-\u0652\u0670\u06D6-\u06ED]/g, "")
      .replace(/[\u0623\u0625\u0622\u0671]/g, "\u0627")
      .replace(/\u0649/g, "\u064A")
      .replace(/\u0629/g, "\u0647")
      .replace(/[\u0624\u0626]/g, "\u0621")
      .replace(/\u0640/g, "")
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .toLowerCase()
      .replace(/[ \t]+/g, " ")
      .trim();
  }
  function iso(str) { return '<span dir="ltr" style="unicode-bidi:isolate">' + str + "</span>"; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  var AR_DATE = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long" });
  var AR_TIME = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { hour: "numeric", minute: "2-digit" });
  function fmtDate(d) { try { return AR_DATE.format(d); } catch (e) { return d.toDateString(); } }
  function fmtTime(d) { try { return AR_TIME.format(d); } catch (e) { return ""; } }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function fmtTimeParts(d) {
    var h = d.getHours() % 12 || 12;
    var m = String(d.getMinutes()).length < 2 ? "0" + d.getMinutes() : String(d.getMinutes());
    return { t: h + ":" + m, ampm: d.getHours() < 12 ? "ص" : "م" };
  }

  /* ---------------- الحالة ---------------- */
  var S;
  function freshState() {
    return { slots: {}, asked: null, done: false, order: null, lastBot: "" };
  }
  S = freshState();

  var SLOT_ORDER = ["place", "size", "type", "color", "area", "visit", "date", "name", "phone"];

  function filled(k) {
    var v = S.slots[k];
    if (k === "size") return !!v;
    if (k === "visit") return v === true || v === false;
    return v !== undefined && v !== null && v !== "";
  }
  function nextMissing() {
    for (var i = 0; i < SLOT_ORDER.length; i++) {
      var k = SLOT_ORDER[i];
      if (k === "date" && S.slots.visit !== true) continue;
      if (!filled(k)) return k;
    }
    return null;
  }

  /* ---------------- استخراج البيانات من كلام العميل ---------------- */
  var PLACE_KEYS = [
    { re: /(سطح|اسطح|رووف|roof|بلكونه|بلكونة)/, v: "سطح" },
    { re: /(جنيه|جنينه|حديقه|جاردن|garden|فيلا|استراحه|شاليه)/, v: "جنينة" },
    { re: /(محل|معرض|شوب|shop|store|كافي|كافيه|مطعم|بوتيك)/, v: "محل" },
    { re: /(فرح|جواز|زفاف|مناسبه|حفله|عزومه|سرادق|wedding|خطوبه|سبوع)/, v: "فرح" },
    { re: /(سياره|سيارات|عربيه|عربيات|جراج|باركينج|parking|carport)/, v: "مظلة سيارات" },
    { re: /(مخزن|مصنع|هنكر|هنجر|warehouse|مستودع)/, v: "مخزن أو مصنع" }
  ];
  var TYPE_KEYS = [
    { re: /(بي في سي|بيفي سي|pvc)/, v: "PVC" },
    { re: /(شفاف|ترانسبرنت|transparent)/, v: "شفاف" },
    { re: /(قماش|شادر|كانفاس|canvas)/, v: "قماش" },
    { re: /(برجولا|برجوله|pergola)/, v: "برجولة" },
    { re: /(سرادق|marquee|خيمه كبيره)/, v: "سرادق" },
    { re: /(كابولي|cantilever)/, v: "كابولي" },
    { re: /(هنجر|هنكر|hangar)/, v: "هنجر" }
  ];
  var COLOR_KEYS = [
    { re: /(ابيض|بيضا|white)/, v: "أبيض" },
    { re: /(بيج|كريمي|كريم|cream|beige)/, v: "بيج / كريمي" },
    { re: /(اخضر|خضرا|green)/, v: "أخضر" },
    { re: /(رمادي|سلفر|فضي|gray|grey)/, v: "رمادي" },
    { re: /(عنابي|احمر|نبيتي|red)/, v: "عنابي" },
    { re: /(شفاف|transparent)/, v: "شفاف" }
  ];
  var WEEKDAYS = [
    { re: /السبت|saturday/, d: 6 },
    { re: /الاحد|sunday/, d: 0 },
    { re: /الاتنين|الاثنين|monday/, d: 1 },
    { re: /الثلاثاء|الثلاث|tuesday/, d: 2 },
    { re: /الاربعاء|الاربع|wednesday/, d: 3 },
    { re: /الخميس|thursday/, d: 4 },
    { re: /الجمعه|الجمعة|friday/, d: 5 }
  ];

  function matchList(text, keys) {
    var t = norm(text);
    for (var i = 0; i < keys.length; i++) if (keys[i].re.test(t)) return keys[i].v;
    return null;
  }

  function extractSize(text) {
    var t = norm(text);
    var m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:م|متر|مترا|m)?\s*(?:x|\*|فى|في|by|×)\s*(\d+(?:[.,]\d+)?)/);
    if (m) {
      var a = parseFloat(String(m[1]).replace(",", ".")), b = parseFloat(String(m[2]).replace(",", "."));
      if (a >= 1 && a <= 80 && b >= 1 && b <= 80) {
        return { w: Math.max(a, b), l: Math.min(a, b), area: +(a * b).toFixed(1) };
      }
    }
    m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:م2|م²|متر مربع|مترمربع|مربع|sqm)/);
    if (m) { var v = parseFloat(String(m[1]).replace(",", ".")); if (v >= 3 && v <= 2000) return { area: v, dims: false }; }
    m = t.match(/(\d{1,4})\s*(?:متر|م)/);
    if (m) { var n = parseInt(m[1], 10); if (n >= 3 && n <= 2000) return { area: n, dims: false }; }
    m = t.match(/^\s*(\d{1,4})\s*$/);
    if (m) { var k = parseInt(m[1], 10); if (k >= 3 && k <= 2000) return { area: k, dims: false }; }
    return null;
  }

  function extractDate(text, now) {
    var t = norm(text);
    if (/(بعد بكره|بعد بكرة)/.test(t)) return addDays(now, 2);
    if (/(بكره|بكره|غدا|غداً|بكره الصبح|tomorrow)/.test(t)) return addDays(now, 1);
    if (/(الاسبوع الجاي|اسبوع جاي|الاسبوع القادم|next week)/.test(t)) return addDays(now, 7);
    for (var i = 0; i < WEEKDAYS.length; i++) {
      if (WEEKDAYS[i].re.test(t)) {
        var diff = (WEEKDAYS[i].d - now.getDay() + 7) % 7;
        return addDays(now, diff === 0 ? 7 : diff);
      }
    }
    var m = t.match(/(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?:\s*[\/\-.]\s*(\d{2,4}))?/);
    if (m) {
      var d = parseInt(m[1], 10), mo = parseInt(m[2], 10), y = m[3] ? parseInt(m[3], 10) : now.getFullYear();
      if (y < 100) y += 2000;
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
        var dt = new Date(y, mo - 1, d, 11, 0, 0);
        if (!m[3] && dt.getTime() < now.getTime() - 86400000) dt = new Date(y + 1, mo - 1, d, 11, 0, 0);
        return dt;
      }
    }
    return null;
  }

  function extractPhone(text) {
    var t = norm(text).replace(/[^\d+]/g, "");
    if (!t) return null;
    if (t.indexOf("+20") === 0) t = "0" + t.slice(3);
    else if (t.indexOf("0020") === 0) t = "0" + t.slice(4);
    else if (t.indexOf("20") === 0 && t.length === 12) t = "0" + t.slice(2);
    var m = t.match(/01[0125]\d{8}/);
    return m ? m[0] : null;
  }

  function matchType(text, place) {
    var t = norm(text);
    var hit = matchList(text, TYPE_KEYS);
    var list = (PLACES[place] && PLACES[place].types) || [];
    if (hit) {
      for (var i = 0; i < list.length; i++) {
        if (norm(list[i]).indexOf(norm(hit)) !== -1) return list[i];
      }
      var map = { "PVC": "مظلة PVC", "شفاف": "تند شفاف", "قماش": "تند قماش", "برجولة": "برجولة", "سرادق": "سرادق فرح", "كابولي": "مظلة كابولي", "هنجر": "هنجر حديد" };
      return map[hit] || null;
    }
    for (var j = 0; j < list.length; j++) if (t.indexOf(norm(list[j])) !== -1) return list[j];
    return null;
  }

  function extractArea(text) {
    var t = norm(text);
    for (var i = 0; i < AREAS.length; i++) {
      if (t.indexOf(norm(AREAS[i])) !== -1) return AREAS[i];
    }
    var known = ["الجيزه", "اكتوبر", "زايد", "الهرم", "فيصل", "المعادي", "التجمع", "مدينه نصر", "المهندسين", "شبرا", "المنصوره", "الاسكندريه", "طنطا", "اسيوط", "الاسماعيليه", "بورسعيد", "السويس", "حلوان", "شبرا الخيمه", "العبور", "الشروق", "بدر", "العاصمه الاداريه"];
    for (var j = 0; j < known.length; j++) if (t.indexOf(known[j]) !== -1) return known[j];
    return null;
  }

  var YES_RE = /^(ايوه|ايوة|اه|ايه|نعم|تمام|اكيد|عايز|محتاج|يلا|ماشي|طبعا|yes|ok|اوك|اكيده|مطلوبه|نفسي)/;
  var NO_RE = /^(لا|لأ|مش|بلاش|مش عايز|مش محتاج|خلاص|no|مفيش|مش ضروري|مافيش)/;

  /* ---------------- أسئلة الشات ---------------- */
  function chips(list) { S.chips = list || []; renderChips(); }

  function askPlace() {
    return {
      text: "أهلاً بيك في " + BRAND.name + ".\nأنا مساعد الطحان، هجهزلك طلب تند كامل والمالك بنفسه يبعتلك السعر بعد ما يشوف التفاصيل.\n\nالتند هيكون فين؟",
      chips: Object.keys(PLACES)
    };
  }
  function askSize() {
    var p = S.slots.place;
    var lead = p ? "تمام، " + p + ". " : "";
    return {
      text: lead + "المقاس قد إيه؟ لو تعرف المقاس اكتبه زي 6×4 متر، ولو مش متأكد اكتب عدد الأمتار المربعة.",
      chips: ["4×3 متر", "6×4 متر", "8×5 متر", "مش عارف المقاس"]
    };
  }
  function askType() {
    var p = S.slots.place || "";
    var info = PLACES[p];
    var types = (info && info.types) || ["مظلة PVC", "تند قماش", "برجولة"];
    var hint = (info && info.hint) ? info.hint + "\n\n" : "";
    return {
      text: hint + "تحب نعملها إيه؟",
      chips: types
    };
  }
  function askColor() {
    return { text: "اللون المفضل إيه؟", chips: COLORS };
  }
  function askArea() {
    return { text: "المكان في أي منطقة أو عنوان؟", chips: AREAS.slice(0, 5).concat(["عنوان تاني"]) };
  }
  function askVisit() {
    return {
      text: "تحب نبعتلك فني يعاين المكان قبل ما يتحدد السعر؟ المعاينة مجانية ومش بتلزمك بحاجة.",
      chips: ["أيوه، عايز معاينة", "لأ، مش محتاج معاينة"]
    };
  }
  function askDate() {
    return { text: "المعاينة تناسبك إمتى؟", chips: ["بكرة", "بعد بكرة", "الأسبوع الجاي", "اختار يوم"] };
  }
  function askName() {
    return { text: "تمام. اسمك إيه؟", chips: [] };
  }
  function askPhone() {
    return { text: "ورقم الموبايل اللي الفني يكلمك عليه؟", chips: [] };
  }
  function askNotes() {
    return { text: "في أي تفاصيل تحب تضيفها للمالك؟ (اختياري — لو مفيش اختار اللي تحت)", chips: ["مفيش حاجة تانية"] };
  }

  var ASKERS = {
    place: askPlace, size: askSize, type: askType, color: askColor, area: askArea,
    visit: askVisit, date: askDate, name: askName, phone: askPhone, notes: askNotes
  };

  /* ---------------- ردود على أسئلة متكررة ---------------- */
  function intentAnswer(t, raw) {
    if (/(بكام|السعر|سعر|كام|تكلفه|تمن|price|cost)/.test(t) && !/\d/.test(t)) {
      return "السعر بيحدده المالك بعد ما يشوف المقاس ونوع التند، ومش بنحب نضرب أرقام من غير معاينة.\nابعتلي التفاصيل وأنا أظبط الطلب كامل وهو يبعتلك السعر على طول.";
    }
    if (/(بتشتغلوا فين|انتو فين|عنوانكم|فين مكانكم|بتخدموا فين|مناطقكم|areas)/.test(t)) {
      return "بنشتغل في: " + (BRAND.areasLine || AREAS.join("، ")) + ".";
    }
    if (/(ضمان|بضمان|warranty)/.test(t)) {
      return "الضمان سنة على القماش واللحامات والمواسير، وأي مشكلة بنرجع نصلّحها في الموقع.";
    }
    if (/(مده التركيب|بتاخد قد ايه|امتى تركبوا|التسليم|مده التنفيذ|كام يوم)/.test(t)) {
      return "بعد الاتفاق على المقاس، الفريق بيدخل يركّب في 2 لـ 4 أيام على حسب حجم الشغل.";
    }
    if (/(ايه انواع|الفرق بين|الانواع|بتعملوا ايه|خدماتكم)/.test(t)) {
      return "بنعمل: مظلات أسطح، تند جنائن، تند محلات (شفاف أو PVC)، سرادقات أفراح، مظلات سيارات، وهناجر للمخازن — وكمان صيانة وتغيير قماش.";
    }
    if (/(اتكلم مع حد|مكالمه|كلموني|رقم تليفون|تليفونكم|فون)/.test(t)) {
      return "تقدر تكلمنا على " + (BRAND.phoneDisplay || BRAND.phone) + " في مواعيد " + (BRAND.hours || "الشغل") + ".\nأو أسيبلك الطلب هنا وأنا أظبطه كامل.";
    }
    if (/(شكرا|تسلم|متشكر|thanks)/.test(t)) return "العفو، تحت أمرك.";
    return null;
  }

  /* ---------------- بناء الطلب والإيميل ---------------- */
  function sizeText() {
    var s = S.slots.size;
    if (!s) return "لسه مش محدد";
    if (s.w && s.l) return s.w + " × " + s.l + " متر (" + s.area + " متر مربع)";
    if (s.area) return s.area + " متر مربع تقريباً";
    return "مش متأكد — محتاج معاينة ومقاس";
  }
  function sizeShort() {
    var s = S.slots.size;
    if (!s) return "";
    if (s.w && s.l) return s.w + "×" + s.l;
    if (s.area) return s.area + " م²";
    return "";
  }
  function visitText() {
    if (S.slots.visit === true) return "مطلوبة" + (S.slots.date ? " — " + fmtDate(S.slots.date) : "");
    if (S.slots.visit === false) return "مش مطلوبة (عرض سعر بس)";
    return "لسه مش محدد";
  }

  function buildOrder() {
    var s = S.slots;
    var rows = [
      ["المكان", s.place || "—"],
      ["المقاس", sizeText()],
      ["نوع التند", s.type || "—"],
      ["اللون", s.color || "—"],
      ["المنطقة / العنوان", s.area || "—"],
      ["المعاينة", visitText()],
      ["الاسم", s.name || "—"],
      ["الموبايل", s.phone || "—"]
    ];
    if (s.notes) rows.push(["ملاحظات العميل", s.notes]);
    S.order = { rows: rows, at: new Date() };
    return S.order;
  }

  function summaryText() {
    var s = S.slots;
    var parts = [];
    var what = (s.type ? s.type : "تند") + (s.place ? " على " + s.place : "");
    parts.push("العميل عايز " + what + (s.color ? " لون " + s.color : "") + (s.size ? "، مقاس " + sizeText() : "") + (s.area ? "، في " + s.area : "") + ".");
    if (s.visit === true) parts.push("طالب معاينة" + (s.date ? " يوم " + fmtDate(s.date) : "") + ".");
    else if (s.visit === false) parts.push("مش طالب معاينة — عايز عرض سعر على طول.");
    parts.push("الطلب كامل ومحتاج تسعير.");
    return parts.join(" ");
  }

  function emailSubject() {
    var s = S.slots;
    var bits = ["طلب جديد من الموقع"];
    if (s.place) bits.push(s.place);
    if (sizeShort()) bits.push(sizeShort());
    if (s.area) bits.push(s.area);
    return bits.join(" — ");
  }

  function emailSubjectHTML() {
    var sz = sizeShort();
    var html = esc(emailSubject());
    if (sz) html = html.split(esc(sz)).join(iso(esc(sz)));
    return html;
  }

  function emailHTML() {
    var s = S.slots, o = S.order || buildOrder();
    var rows = o.rows.map(function (r) {
      var val = esc(r[1]);
      if (r[0] === "الموبايل" && s.phone) val = '<a href="tel:' + esc(s.phone) + '">' + esc(s.phone) + "</a>";
      return "<tr><th>" + esc(r[0]) + "</th><td>" + val + "</td></tr>";
    }).join("");
    var to = BRAND.email || "orders@eltahantent.com";
    return '' +
      '<div class="th-em">' +
        '<h2 class="th-em-subject">' + emailSubjectHTML() + "</h2>" +
        '<div class="th-em-meta">' +
          '<div class="th-em-av">ط</div>' +
          '<div class="th-em-from"><b>مساعد الطحان — الموقع</b><br>' +
            '<span class="th-em-addr">bot@eltahantent.com</span></div>' +
        "</div>" +
        '<div class="th-em-to"><div>إلى: <span dir="ltr">' + esc(to) + "</span></div>" +
        "<div>" + esc(fmtDate(o.at)) + ' — <span dir="ltr">' + esc(fmtTimeParts(o.at).t) + "</span> " + esc(fmtTimeParts(o.at).ampm) + "</div></div>" +
        '<div class="th-em-body">' +
          '<p class="th-em-lead">فيه طلب جديد جاي من الشات على الموقع. التفاصيل كلها تحت — كفاية تكلم العميل وتحدد السعر.</p>' +
          '<table class="th-em-table">' + rows + "</table>" +
          '<div class="th-em-summary"><span class="th-lbl">ملخص المساعد</span><p>' + esc(summaryText()) + "</p></div>" +
          '<p class="th-em-sign">الطلب اتعمل من الشات الآلي على الموقع — ' + esc(fmtDate(o.at)) + "، " + esc(fmtTime(o.at)) + " (القاهرة).<br>لو حابب ترد على العميل على واتساب: " + esc(s.phone || "") + "</p>" +
        "</div>" +
      "</div>";
  }

  function emailPlain() {
    var s = S.slots, o = S.order || buildOrder();
    var lines = [
      "الموضوع: " + emailSubject(),
      "من: مساعد الطحان — الموقع <bot@eltahantent.com>",
      "إلى: " + (BRAND.email || "orders@eltahantent.com"),
      "التاريخ: " + fmtDate(o.at) + " — " + fmtTime(o.at),
      "",
      "فيه طلب جديد جاي من الشات على الموقع.",
      ""
    ];
    o.rows.forEach(function (r) { lines.push(r[0] + ": " + r[1]); });
    lines.push("", "ملخص المساعد: " + summaryText());
    return lines.join("\n");
  }

  /* ---------------- الرسم ---------------- */
  var root, panel, bodyEl, chipsEl, inputEl, launcher, modal, mailBody, toastEl;

  function buildUI() {
    root = el("div", "th-root");
    root.setAttribute("dir", "rtl");

    launcher = el("button", "th-launcher");
    launcher.type = "button";
    launcher.setAttribute("aria-label", "افتح شات الطحان للتند");
    launcher.innerHTML =
      '<span class="th-dot"></span>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 19 12 5l9.5 14"/><path d="M7 19h10"/><path d="M12 5v14"/></svg>' +
      "<span>اسأل عن تندك</span>";

    panel = el("div", "th-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "مساعد الطحان للتند");
    panel.innerHTML =
      '<div class="th-head">' +
        '<div class="th-avatar">ط</div>' +
        '<div class="th-head-txt"><span class="th-head-name">مساعد الطحان</span>' +
        '<span class="th-head-status"><i class="th-live"></i> بيرد عليك في ثواني</span></div>' +
        '<button type="button" class="th-close" aria-label="اقفل الشات"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      "</div>" +
      '<div class="th-body" id="th-body"></div>' +
      '<div class="th-chips"></div>' +
      '<div class="th-compose">' +
        '<input class="th-input" type="text" inputmode="text" autocomplete="off" placeholder="اكتب هنا…" aria-label="اكتب رسالتك">' +
        '<button type="button" class="th-send" aria-label="ابعت"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.1 15 12 3.4 13.9z"/></svg></button>' +
      "</div>" +
      '<div class="th-foot">مساعد آلي — بياناتك بتوصل لصاحب الشركة بس</div>';

    modal = el("div", "th-modal");
    modal.innerHTML =
      '<div class="th-mail" role="dialog" aria-label="معاينة الإيميل">' +
        '<div class="th-mail-bar">' +
          '<div><div class="th-title">الإيميل اللي هيوصل للمالك</div><div class="th-sub">معاينة — مش بيتبعت من الديمو</div></div>' +
          '<button type="button" class="th-mail-close" aria-label="اقفل"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
        "</div>" +
        '<div class="th-mail-scroll"></div>' +
        '<div class="th-mail-foot">' +
          '<button type="button" class="th-btn th-btn--primary" data-act="copy"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg> انسخ الإيميل</button>' +
          '<button type="button" class="th-btn th-btn--ghost" data-act="close">تمام</button>' +
        "</div>" +
      "</div>";

    toastEl = el("div", "th-toast");

    root.appendChild(launcher);
    root.appendChild(panel);
    root.appendChild(modal);
    root.appendChild(toastEl);
    document.body.appendChild(root);

    bodyEl = panel.querySelector(".th-body");
    chipsEl = panel.querySelector(".th-chips");
    inputEl = panel.querySelector(".th-input");
    mailBody = modal.querySelector(".th-mail-scroll");

    launcher.addEventListener("click", open);
    panel.querySelector(".th-close").addEventListener("click", close);
    modal.querySelector(".th-mail-close").addEventListener("click", closeModal);
    modal.addEventListener("click", function (e) { if (e.target === modal) closeModal(); });
    modal.querySelector('[data-act="close"]').addEventListener("click", closeModal);
    modal.querySelector('[data-act="copy"]').addEventListener("click", copyEmail);
    panel.querySelector(".th-send").addEventListener("click", onSend);
    inputEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); onSend(); }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (modal.classList.contains("is-open")) closeModal();
      else if (panel.classList.contains("is-open")) close();
    });
    ensureFont();
  }

  function ensureFont() {
    if (document.getElementById("th-font")) return;
    var l = document.createElement("link");
    l.id = "th-font";
    l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap";
    document.head.appendChild(l);
  }

  function renderChips() {
    chipsEl.innerHTML = "";
    (S.chips || []).forEach(function (c) {
      var b = el("button", "th-chip", esc(c));
      b.type = "button";
      b.addEventListener("click", function () { onSend(c); });
      chipsEl.appendChild(b);
    });
  }

  function scrollBottom() {
    requestAnimationFrame(function () { bodyEl.scrollTop = bodyEl.scrollHeight; });
    setTimeout(function () { bodyEl.scrollTop = bodyEl.scrollHeight; }, 80);
  }

  function push(role, html, cls) {
    var wrap = el("div", "th-msg th-msg--" + role);
    var b = el("div", "th-bubble " + (cls || ""), html);
    wrap.appendChild(b);
    bodyEl.appendChild(wrap);
    scrollBottom();
    return wrap;
  }

  function typing() {
    var wrap = el("div", "th-msg th-msg--bot");
    wrap.setAttribute("data-typing", "1");
    wrap.innerHTML = '<div class="th-bubble th-typing"><i></i><i></i><i></i></div>';
    bodyEl.appendChild(wrap);
    scrollBottom();
    return wrap;
  }

  var queue = Promise.resolve();
  function botSay(text, opts) {
    opts = opts || {};
    queue = queue.then(function () {
      var t = typing();
      var delay = Math.min(950, 260 + text.length * 9) * CFG.speed;
      return new Promise(function (res) {
        setTimeout(function () {
          if (t.parentNode) t.parentNode.removeChild(t);
          push("bot", text, opts.cls);
          if (opts.chips) { chips(opts.chips); }
          res();
        }, delay);
      });
    });
    return queue;
  }

  /* ---------------- تدفق المحادثة ---------------- */
  var NUDGE = {
    place: "لو مش متأكد، اختار «سطح» — ده أكتر طلب عندنا.",
    size: "لو مش عارف المقاس بالظبط، اختار «مش عارف المقاس» والفني هيقيس في المعاينة.",
    type: "لو مش متأكد من النوع، اختار اللي قريب من مكانك وأنا أكتب للمالك إنه ممكن يتغير.",
    color: "«أبيض» هو اللون الأكثر طلباً لو مش متأكد.",
    area: "اسم المنطقة بس كفاية، زي «فيصل» أو «التجمع».",
    visit: "المعاينة مجانية ومش بتلزمك بحاجة.",
    date: "اكتب اليوم اللي يناسبك، زي «الخميس».",
    name: "الاسم الأول بس كفاية.",
    phone: "الرقم 11 رقم وبيبدأ بـ 010 أو 011 أو 012 أو 015."
  };
  var SHORT = {
    place: "بس عشان أجهزلك الطلب — التند هيكون فين؟",
    size: "المقاس قد إيه تقريباً؟",
    type: "تحب نعملها إيه؟",
    color: "اللون إيه؟",
    area: "المكان في أي منطقة؟",
    visit: "تحب معاينة ولا عرض سعر بس؟",
    date: "المعاينة تناسبك إمتى؟",
    name: "اسمك إيه؟",
    phone: "الموبايل كام؟"
  };

  function askSlot(k, ack) {
    if (!k) return;
    S.asked = k;
    S.askCount = S.askCount || {};
    S.askCount[k] = (S.askCount[k] || 0) + 1;
    var q = ASKERS[k]();
    var text = q.text;
    if (S.askCount[k] > 1 && NUDGE[k]) text += "\n" + NUDGE[k];
    if (ack) text = ack + "\n\n" + text;
    botSay(text, { chips: q.chips });
  }

  function sizeTextOf(sz) {
    if (!sz) return "";
    if (sz.w && sz.l) return sz.w + " × " + sz.l + " متر";
    if (sz.area) return sz.area + " متر مربع";
    return "مقاس مش متأكد منه";
  }

  function onSend(preset) {
    var text = (typeof preset === "string" ? preset : inputEl.value || "").trim();
    if (!text) return;
    inputEl.value = "";
    push("user", esc(text));
    chips([]);
    handle(text);
  }

  function handle(text) {
    var t = norm(text);

    if (/(ابدأ من جديد|ابدا من جديد|من الاول|من الأول|الغاء|إلغاء|reset|استارت|نبدأ من جديد)/.test(t)) {
      resetFlow(true);
      return;
    }
    if (S.done) {
      botSay("طلبك جاهز فوق. لو عايز طلب جديد اضغط «ابدأ من جديد».");
      chips(["ابدأ من جديد"]);
      return;
    }

    if (/^(عنوان تاني|عنوان تانى|اكتب عنواني)$/.test(t)) {
      botSay("اكتب العنوان بالتفصيل — المنطقة والشارع لو تحب، وأنا أسجله للمالك.");
      return;
    }
    if (/^(اختار يوم|اختار اليوم|يوم تاني)$/.test(t)) {
      botSay("اكتب اليوم اللي يناسبك — مثلاً «الخميس» أو «15/12».");
      chips(["بكرة", "بعد بكرة", "الخميس", "السبت"]);
      return;
    }

    var before = JSON.stringify(S.slots);
    var got = {};

    // المكان
    var place = matchList(text, PLACE_KEYS);
    if (place && !S.slots.place) got.place = place;

    // المقاس
    if (!S.slots.size) {
      var size = extractSize(text);
      if (size) got.size = size;
      else if (/مش عارف|مش متأكد|معرفش|مش عارفه|تقريبا|مش عارف المقاس/.test(t)) got.size = { unknown: true };
    }

    // النوع
    if (!S.slots.type) {
      var ty = matchType(text, got.place || S.slots.place);
      if (ty) got.type = ty;
    }

    // اللون
    if (!S.slots.color) {
      var co = matchList(text, COLOR_KEYS);
      if (co) got.color = co;
    }

    // المنطقة
    if (!S.slots.area) {
      var ar = extractArea(text);
      if (ar) got.area = ar;
      else if (S.asked === "area" && text.trim().length > 2) {
        got.area = text.trim().replace(/^(في|فى|عنواني|العنوان|انا في)\s+/i, "");
      }
    }

    // المعاينة
    if (S.slots.visit === undefined) {
      if (YES_RE.test(t)) got.visit = true;
      else if (NO_RE.test(t)) got.visit = false;
      else if (S.asked === "visit") {
        if (/(معاينه|معاينة|فني|يبعت|يبعتوا)/.test(t)) got.visit = true;
        else if (/(عرض سعر|سعر بس|مش عايز)/.test(t)) got.visit = false;
      }
    }

    // التاريخ
    if (S.slots.visit === true && !S.slots.date) {
      var dt = extractDate(text, new Date());
      if (dt) got.date = dt;
    }

    // الموبايل
    if (!S.slots.phone) {
      var ph = extractPhone(text);
      if (ph) got.phone = ph;
    }

    // الاسم (بس لو السؤال كان الاسم، عشان ما ناكلش كلام تاني)
    if (!S.slots.name && S.asked === "name" && !got.place && !got.size && !got.type && text.trim().length >= 2) {
      var nm = text.trim().replace(/^(انا|أنا|اسمي|إسمي|معاك|معاكي|هو)\s+/i, "").replace(/[.،,]+$/, "");
      if (nm.length >= 2 && nm.split(" ").length <= 4) got.name = nm;
    }

    // الملاحظات
    if (S.asked === "notes" && !got.place && !got.size && !got.type && !got.color && !got.area) {
      if (/^(مفيش|مافيش|لا|تمام|خلاص|مش)/.test(t)) got.notes = "";
      else got.notes = text.trim();
    }

    Object.keys(got).forEach(function (k) { S.slots[k] = got[k]; });

    if (S.slots.visit === true && !S.slots.date && S.asked === "date") {
      // مفيش تاريخ مفهوم
      botSay("معلش، اليوم مش واضح. اكتب مثلاً «الخميس» أو «15/12».");
      chips(["بكرة", "بعد بكرة", "الخميس", "السبت"]);
      return;
    }
    if (S.asked === "phone" && !S.slots.phone && /\d/.test(t)) {
      botSay("الرقم شكله ناقص. الموبايل المصري 11 رقم وبيبدأ بـ 010 أو 011 أو 012 أو 015 — مثال: 01012345678");
      return;
    }

    // رد على سؤال عام + نكمل
    var ans = intentAnswer(t, text);
    var progressed = before !== JSON.stringify(S.slots);

    if (ans && !progressed) {
      botSay(ans);
      var again = ASKERS[S.asked] ? ASKERS[S.asked]() : null;
      if (again && !S.done) botSay(SHORT[S.asked] || again.text, { chips: again.chips });
      return;
    }
    if (ans && progressed) botSay(ans);

    if (S.slots.visit === false) S.slots.date = undefined;

    var ackBits = [];
    if (got.place) ackBits.push(got.place);
    if (got.size) ackBits.push(sizeTextOf(got.size));
    if (got.color) ackBits.push("لون " + got.color);
    if (got.area) ackBits.push(got.area);
    if (got.visit === true) ackBits.push("معاينة" + (got.date ? " " + fmtDate(got.date) : ""));
    var ack = ackBits.length >= 2 ? "تمام — " + ackBits.join("، ") : "";

    var nm2 = nextMissing();
    if (!nm2) {
      if (!S.notesAsked) {
        S.notesAsked = true;
        askSlot("notes", ack);
        return;
      }
      return finalize();
    }
    askSlot(nm2, ack);
  }

  function finalize() {
    S.done = true;
    var o = buildOrder();
    queue = queue.then(function () {
      var t = typing();
      return new Promise(function (res) {
        setTimeout(function () {
          if (t.parentNode) t.parentNode.removeChild(t);
          var name = S.slots.name ? "، يا " + esc(S.slots.name) : "";
          push("bot", "تمام" + name + "\nالطلب جاهز — دي كل التفاصيل:");
          var card = el("div", "th-order");
          var rowsHTML = o.rows.map(function (r) {
            return '<div class="th-row"><span>' + esc(r[0]) + "</span><span>" + esc(r[1]) + "</span></div>";
          }).join("");
          card.innerHTML =
            '<div class="th-order-head"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg> الطلب — ' + esc(S.slots.place || "") + " " + iso(esc(sizeShort())) + "</div>" +
            '<div class="th-order-rows">' + rowsHTML + "</div>" +
            '<div class="th-order-actions">' +
              '<button type="button" class="th-btn th-btn--primary" data-act="email"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="m3 7 9 6 9-6"/></svg> شوف الإيميل اللي هيوصل للمالك</button>' +
              '<button type="button" class="th-btn th-btn--ghost" data-act="again">طلب جديد</button>' +
            "</div>";
          bodyEl.appendChild(card);
          scrollBottom();
          card.querySelector('[data-act="email"]').addEventListener("click", openModal);
          card.querySelector('[data-act="again"]').addEventListener("click", function () { resetFlow(true); });
          chips([]);
          res();
        }, 700 * CFG.speed);
      });
    }).then(function () {
      return new Promise(function (res) {
        setTimeout(function () {
          push("bot", "ده اللي هيوصل لإيميل المالك بالظبط — كل اللي قلته فوق. حد من الفريق هيكلمك على " + (S.slots.phone || "") + "، والسعر يوصلك بعد ما يشوف التفاصيل.");
          scrollBottom();
          res();
        }, 520 * CFG.speed);
      });
    });
  }

  function resetFlow(announce) {
    S = freshState();
    bodyEl.innerHTML = "";
    if (announce) botSay("ماشي، نبدأ من الأول.");
    setTimeout(function () { askSlot("place"); }, 120 * CFG.speed);
  }

  /* ---------------- فتح وقفل ---------------- */
  function open() {
    panel.classList.add("is-open");
    launcher.classList.add("is-hidden");
    if (!bodyEl.childElementCount) askSlot("place");
    setTimeout(function () { try { inputEl.focus({ preventScroll: true }); } catch (e) {} }, 320);
  }
  function close() {
    panel.classList.remove("is-open");
    launcher.classList.remove("is-hidden");
  }
  function openModal() {
    if (!S.order) buildOrder();
    mailBody.innerHTML = emailHTML();
    modal.classList.add("is-open");
    mailBody.scrollTop = 0;
  }
  function closeModal() { modal.classList.remove("is-open"); }

  function copyEmail() {
    var txt = emailPlain();
    var done = function () { showToast("الإيميل اتنسخ"); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = txt;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { showToast("مش قادر ينسخ — خد الإيميل من الشاشة"); }
      document.body.removeChild(ta);
    }
  }
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("is-on");
    setTimeout(function () { toastEl.classList.remove("is-on"); }, 2200);
  }

  /* ---------------- تشغيل ---------------- */
  function boot() {
    if (document.querySelector(".th-root")) return;
    buildUI();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.TahanAgent = {
    open: open,
    close: close,
    reset: function () { resetFlow(true); open(); },
    getOrder: function () { return JSON.parse(JSON.stringify(S.slots)); },
    getEmail: function () { return emailPlain(); },
    _cfg: CFG
  };
})();
