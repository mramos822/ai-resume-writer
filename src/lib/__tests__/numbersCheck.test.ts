/**
 * @jest-environment node
 */
import { hasResultNumber, evaluateAuto } from "@/lib/reviewRubric";
import type { ProfileData } from "@/context/profileContext";

describe("hasResultNumber", () => {
  it.each([
    "Launched a game with 670+ registered users",
    "Played 4,800+ games",
    "Cut costs by 40%",
    "Raised $2M in funding",
    "Led a team of 5 engineers",
    "Designed a schema with 22 versioned migrations",
    "Made the page 2x faster",
    "Reached 10k visits a month",
    "Served 100 customers a day",
  ])("counts a real result: %s", (b) => expect(hasResultNumber(b)).toBe(true));

  it.each([
    "Stored files in S3 and CloudFront",
    "Built a Three.js 3D globe",
    "Ran servers on EC2",
    "Wrote ES6 modules",
    "Worked on Web3 wallets",
    "Deployed to K8s",
    "Built the app since 2023",
    "Led planning for Q3",
  ])("does not count digits that are part of a name or a year: %s", (b) => expect(hasResultNumber(b)).toBe(false));
});

describe("the numbers guideline", () => {
  const job = (accomplishments: string[]) => ({ id: "1", company: "Acme", title: "Engineer", description: "", startDate: "2024-01", endDate: "", current: true, accomplishments });
  const profile = (bullets: string[]) => ({ name: "A", jobHistory: [job(bullets)] }) as unknown as ProfileData;
  const verdict = (bullets: string[]) => evaluateAuto(profile(bullets), null, "classic", null).find((r) => r.id === "numbers")?.verdict;

  it("fails a resume whose only digits are tool names", () => {
    expect(verdict(["Stored files in S3", "Built a 3D globe", "Ran servers on EC2", "Wrote ES6 modules"])).toBe("fail");
  });

  it("passes when enough bullets carry a real result", () => {
    expect(verdict(["Served 670+ users", "Cut costs by 40%", "Wrote docs", "Built a 3D globe"])).toBe("pass");
  });
});
