/**
 * @jest-environment node
 */
import { renderResumeDetailed, RESUME_TEMPLATES, trackingOf, MAX_TRACKING } from "@/lib/pdfResume";
import type { ProfileData } from "@/context/profileContext";

const job = (n: number) => ({
  id: String(n),
  company: `Company ${n}`,
  title: "Programmer",
  description: "",
  startDate: "2015-12",
  endDate: "",
  current: true,
  accomplishments: [
    "Worked to enhance software systems to help educators, scientists and policy experts already working on some of humanity's greatest challenges.",
    "Developed and enhanced programs to increase accuracy and lower costs.",
    "Handled debugging and testing to a high success rate.",
  ],
});

const base: ProfileData = {
  name: "Taylor Cook",
  jobTitle: "Software Engineer",
  contactInfo: { email: "taylor@example.com", phone: "(315) 802-8179", address: "Palo Alto, CA" },
  careerObjective: "Innovative programmer who likes building useful things.",
  skills: ["Performance Optimization", "Scripting", "Software Design"],
  jobHistory: [job(1), job(2)],
  education: [{ id: "e", school: "Boston College", degree: "MSc Computer Science", startDate: "2001-08", endDate: "2004-06" }],
  internships: [{ ...job(3), title: "Intern" }],
  projects: [
    {
      id: "p",
      name: "Budget Tracker",
      description: "Web app to track spending.",
      technologies: ["React", "Node.js"],
      startDate: "",
      endDate: "",
      accomplishments: ["Used by 200+ students."],
    },
  ],
};

/** Counts PDF page objects (`/Type /Page`, but not `/Type /Pages`). */
const pageCount = (buf: Buffer) => (buf.toString("latin1").match(/\/Type \/Page(?!s)/g) ?? []).length;

describe.each(["modern", "classic", "creative", "essential", "executive", "tech"])("%s template", (template) => {
  it("produces a valid one-page PDF at normal size for a typical resume", async () => {
    const r = await renderResumeDetailed(base, template);
    expect(r.buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(r.pages).toBe(1);
    expect(pageCount(r.buffer)).toBe(1);
    expect(r.scale).toBeGreaterThanOrEqual(1);
  });

  it("shrinks a very long resume to keep it on a single page", async () => {
    const long = { ...base, jobHistory: Array.from({ length: 8 }, (_, i) => job(i + 1)) };
    const r = await renderResumeDetailed(long, template);
    expect(pageCount(r.buffer)).toBe(1);
    expect(r.scale).toBeLessThan(1);
  });

  it("reports characters the built-in fonts cannot draw", async () => {
    const r = await renderResumeDetailed({ ...base, name: "李雷 Cook" }, template);
    expect(r.droppedChars).toContain("李");
  });

  it("works with an almost empty profile", async () => {
    const r = await renderResumeDetailed(
      { ...base, careerObjective: "", skills: [], jobHistory: [], education: [], internships: [], projects: [] },
      template
    );
    expect(pageCount(r.buffer)).toBe(1);
  });
});

it("falls back to the classic layout for an unknown template name", async () => {
  const r = await renderResumeDetailed(base, "does-not-exist");
  expect(pageCount(r.buffer)).toBe(1);
});

describe("resume language", () => {
  it("draws a Spanish resume (headings, months, Actualidad) for every template", async () => {
    for (const t of ["classic", "modern", "creative", "essential", "executive", "tech"]) {
      const r = await renderResumeDetailed({ ...base, jobHistory: [job(1)] }, t, { lang: "es" });
      expect(r.buffer.length).toBeGreaterThan(1000);
      expect(r.pages).toBeLessThanOrEqual(1);
    }
  });
});

describe("every look", () => {
  it("draws a one page PDF for all the templates, with a long profile and in Spanish", async () => {
    const { RESUME_TEMPLATES } = await import("@/lib/pdfResume");
    expect(RESUME_TEMPLATES.length).toBe(25);
    for (const t of RESUME_TEMPLATES) {
      for (const lang of ["en", "es"] as const) {
        const r = await renderResumeDetailed({ ...base, jobHistory: [job(1), job(2), job(3)], skillGroups: { A: "Tools" } }, t, { lang });
        expect(r.buffer.length).toBeGreaterThan(1000);
        expect(r.pages).toBe(1);
      }
    }
  });
});

describe("every look draws a profile with no jobs and a volunteering and interests section", () => {
  const noJobs: ProfileData = { ...base, jobHistory: [], internships: [], projects: [], interests: ["Community volunteer", "Chess club captain", "Photography"] };
  it.each([...RESUME_TEMPLATES])("%s", async (template) => {
    const r = await renderResumeDetailed(noJobs, template);
    expect(r.buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(r.pages).toBe(1);
  });
});

describe("characters outside Latin-1", () => {
  const european = { ...base, name: "Łukasz Żółć-Şahin", jobTitle: "Inżynier oprogramowania", skills: ["Żółć", "Čeština", "Ελληνικά", "Русский", "Türkçe"] };
  it.each(["classic", "ats", "executive", "modern", "banner"])("draws Polish, Czech, Turkish, Greek and Cyrillic in %s without dropping them", async (look) => {
    const r = await renderResumeDetailed(european, look);
    expect(r.droppedChars).toEqual([]);
    expect(r.buffer.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("still reports what no bundled font can draw (Chinese, Arabic, emoji)", async () => {
    const r = await renderResumeDetailed({ ...base, name: "Taylor 李雷 مرحبا 🙂" }, "classic");
    expect(r.droppedChars.length).toBeGreaterThan(0);
    expect(r.droppedChars.join("")).toContain("李");
    expect(r.droppedChars.join("")).not.toContain("T");
  });
});

describe("letter-spacing", () => {
  it("is held to a small part of the font size so readers do not split titles into single letters", () => {
    expect(MAX_TRACKING).toBeLessThanOrEqual(0.06);
    expect(trackingOf(1.2, 10)).toBeCloseTo(0.5); // a title that asked for 12% gets 5%
    expect(trackingOf(6, 38)).toBeCloseTo(1.9); // the big tracked name of a look
    expect(trackingOf(0.4, 7)).toBeCloseTo(0.35);
  });

  it("leaves text with no spacing, or little, as it is", () => {
    expect(trackingOf(undefined, 10)).toBe(0);
    expect(trackingOf(0.2, 10)).toBe(0.2);
  });
});

describe("clickable links", () => {
  const withLinks: ProfileData = {
    ...base,
    links: [
      { label: "GitHub", url: "github.com/sam" },
      { label: "LinkedIn", url: "https://www.linkedin.com/in/sam-ramos/" },
      { label: "Website", url: "javascript:alert(1)" },
    ],
  };
  const uris = (buf: Buffer) => [...buf.toString("latin1").matchAll(/\/URI \(([^)]*)\)/g)].map((m) => m[1]);

  it.each(["modern", "classic", "creative", "essential", "executive", "tech", "sidebar"])("%s: email, GitHub and LinkedIn can be clicked", async (template) => {
    const found = uris((await renderResumeDetailed(withLinks, template)).buffer);
    expect(found).toContain("mailto:taylor@example.com");
    expect(found).toContain("https://github.com/sam");
    expect(found).toContain("https://www.linkedin.com/in/sam-ramos/");
  });

  it("never makes a link out of something that is not http(s)", async () => {
    const found = uris((await renderResumeDetailed(withLinks, "classic")).buffer);
    expect(found.some((u) => /javascript:/i.test(u))).toBe(false);
  });
  it.each(["classic", "essential", "tech", "executive"])("%s: every link rectangle sits on the page and has a size", async (template) => {
    const text = (await renderResumeDetailed(withLinks, template)).buffer.toString("latin1");
    const rects = [...text.matchAll(/\/Rect \[([^\]]+)\]/g)].map((m) => m[1].trim().split(/\s+/).map(Number));
    expect(rects.length).toBeGreaterThanOrEqual(3);
    for (const [x1, y1, x2, y2] of rects) {
      expect([x1, y1, x2, y2].every(Number.isFinite)).toBe(true);
      expect(x2).toBeGreaterThan(x1);
      expect(y2).toBeGreaterThan(y1);
      expect(x1).toBeGreaterThanOrEqual(0);
      expect(x2).toBeLessThanOrEqual(596);
      expect(y1).toBeGreaterThanOrEqual(0);
      expect(y2).toBeLessThanOrEqual(843);
    }
  });
});
