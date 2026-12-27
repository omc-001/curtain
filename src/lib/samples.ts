export type Scenario = "scholarship" | "exam" | "custom";

const style = `
*{box-sizing:border-box}body{margin:0;background:#f5f6f8;color:#182338;font-family:Arial,sans-serif;font-size:15px}
.mast{background:#183453;color:white;padding:20px 26px;display:flex;align-items:center;gap:12px}
.seal{border:1px solid #9fb6cf;border-radius:50%;width:38px;height:38px;display:grid;place-items:center;font-size:20px}
.mast small{display:block;color:#c5d6e7;font-size:10px;letter-spacing:1.7px;margin-bottom:3px}
.wrap{max-width:650px;margin:24px auto;padding:0 20px}.sheet{background:white;border:1px solid #d8dee7;border-radius:10px;padding:24px;box-shadow:0 3px 12px #1e34500a}
h1{font-size:25px;margin:0 0 7px;letter-spacing:-.7px}p{color:#46566b;line-height:1.5;margin:0 0 20px}
label,.field-title{display:block;font-weight:600;font-size:14px;margin:0 0 7px}.field{margin-bottom:16px}
input:not([type=checkbox]),select{width:100%;height:42px;border:1px solid #9ba9ba;border-radius:6px;background:white;color:#182338;padding:0 12px;font:inherit}
.submit-btn,button[type=submit]{display:inline-block;background:#183f69;color:white;border:0;border-radius:6px;padding:12px 18px;font:600 15px Arial,sans-serif;cursor:pointer}
.fake-check{display:inline-block;width:19px;height:19px;border:2px solid #78899b;border-radius:3px;vertical-align:middle;margin-right:8px}
[data-mouse-action]{cursor:pointer}
[data-mouse-action="toggle"][data-mouse-checked="true"]::after{content:"✓";display:block;text-align:center;color:#183f69;font-weight:bold}
`;

function documentHtml(title: string, form: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${style}</style></head><body>
  <div class="mast"><span class="seal" aria-hidden="true">✦</span><div><small>STUDENT SERVICES</small><strong>${title}</strong></div></div>
  <main class="wrap"><div class="sheet">${form}</div></main></body></html>`;
}

export const samples: Record<Exclude<Scenario, "custom">, string> = {
  scholarship: documentHtml("National Scholarship Portal", `<h1>Scholarship application</h1><p>Complete your student details to apply for financial assistance.</p>
  <form><div class="field"><input name="fullName" placeholder="Full name" required></div>
  <div class="field"><label for="student-id">Student ID</label><input id="student-id" name="studentId" placeholder="e.g. STU1024" required></div>
  <div class="field"><input name="annualIncome" type="number" placeholder="Annual family income" required></div>
  <div class="field"><label for="course">Course</label><select id="course" name="course" required><option value="">Select a course</option><option>Computer Science</option><option>Engineering</option><option>Arts</option></select></div>
  <div class="submit-btn" data-mouse-action="submit">Submit Application</div></form>`),
  exam: documentHtml("College Examination Office", `<h1>Exam registration</h1><p>Register for the upcoming semester examination.</p>
  <form><div class="field"><label for="roll">University Roll No</label><input id="roll" name="roll" required placeholder="e.g. UNI2048"></div>
  <div class="field"><label for="semester">Semester</label><select id="semester" name="semester" required><option value="">Select semester</option><option>Semester 1</option><option>Semester 2</option></select></div>
  <div class="field"><span class="fake-check" data-mouse-action="toggle" data-mouse-required="true"></span><span>Confirm Exam Rules</span></div>
  <button type="submit" tabindex="-1">Complete Registration</button></form>`),
};

// The sandbox also disables scripts. Sanitization protects exported HTML and blocks external resources.
export function sanitizeUserHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("[onclick]").forEach(el => {
    if (!el.hasAttribute("data-mouse-action")) el.setAttribute("data-mouse-action", "activate");
  });
  doc.querySelectorAll("script,iframe,object,embed,base,link,meta,svg,math,template,noscript,video,audio,source").forEach(el => el.remove());
  doc.querySelectorAll("*").forEach(el => {
    for (const attr of Array.from(el.attributes)) {
      const key = attr.name.toLowerCase();
      if (key.startsWith("on") || ["src", "srcset", "href", "action", "formaction", "xlink:href", "http-equiv"].includes(key) ||
        /javascript\s*:|vbscript\s*:|url\s*\(|@import|expression\s*\(/i.test(attr.value)) el.removeAttribute(attr.name);
    }
  });
  doc.querySelectorAll("style").forEach(el => {
    if (/url\s*\(|@import|expression\s*\(/i.test(el.textContent || "")) el.remove();
  });
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}
