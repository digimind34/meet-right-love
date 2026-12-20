import { z } from "zod";
export const denominations = [
  "RCCG",
  "Winners Chapel",
  "CCC",
  "Catholic",
  "Anglican",
  "Other",
] as const;
export const intents = [
  "Courtship toward marriage",
  "Dating",
  "Open to long-distance from Nigeria",
  "Must raise children in the faith",
  "Open to relocating",
  "Friendship first",
] as const;
export const interests = [
  "Live music",
  "Food & cooking",
  "Reading",
  "Football",
  "Volunteering",
  "Hiking",
  "Gospel music",
  "Travel",
  "Art",
  "Fitness",
  "Board games",
  "Film",
] as const;
export const cities = [
  "Toronto",
  "Scarborough",
  "Mississauga",
  "Oshawa",
  "Brampton",
  "Markham",
  "Vaughan",
  "Ajax",
  "Pickering",
  "Oakville",
  "Whitby",
  "Richmond Hill",
  "Milton",
  "Burlington",
  "Greater Toronto Area",
] as const;
export const genders = ["Woman", "Man", "Nonbinary", "Another gender"] as const;
export const orientations = [
  "Straight",
  "Gay",
  "Lesbian",
  "Bisexual",
  "Pansexual",
  "Other",
  "Prefer not to say",
] as const;
export const questions = [
  "My ideal Sunday…",
  "A value I live by…",
  "My favourite way to connect…",
  "A little thing that brings me joy…",
] as const;
export const badges = {
  selfie: "Real Person",
  id: "ID Verified",
  community: "Community Vouched",
};
export function age(
  dob: string,
  today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Toronto",
  }),
) {
  if (!z.iso.date().safeParse(dob).success) return -1;
  return (
    Number(today.slice(0, 4)) -
    Number(dob.slice(0, 4)) -
    Number(today.slice(5) < dob.slice(5))
  );
}
export const safeText = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .refine(
    (x) =>
      !/(church|parish|chapel|cathedral|assembly|congregation|https?:|@|\d[\d ()+-]{6})/iu.test(
        x,
      ),
  );
export const basics = z.object({
  name: safeText.pipe(
    z
      .string()
      .max(35)
      .regex(/^[\p{L}\p{M} ’'-]+$/u),
  ),
  dob: z.string().refine((x) => age(x) >= 18 && age(x) < 120),
  gender: z.enum(genders),
  orientation: z.enum(orientations),
});
export const form = basics.extend({
  denomination: z.enum(denominations),
  intents: z.array(z.enum(intents)).min(1).max(intents.length),
  interests: z.array(z.enum(interests)).max(interests.length),
  photos: z
    .array(z.uuid())
    .min(2)
    .max(6)
    .refine((ids) => new Set(ids).size === ids.length),
  prompts: z
    .array(z.object({ question: z.enum(questions), answer: safeText }))
    .min(1)
    .max(3),
  city: z.enum(cities),
  hide: z.boolean(),
  church: z.string().trim().max(100).optional(),
});
export type Draft = {
  name: string;
  dob: string;
  gender: string;
  orientation: string;
  denomination: string;
  intents: string[];
  interests: string[];
  photos: string[];
  prompts: { question: string; answer: string }[];
  city: string;
  hide: boolean;
};
export const empty: Draft = {
  name: "",
  dob: "",
  gender: "",
  orientation: "",
  denomination: "",
  intents: [],
  interests: [],
  photos: [],
  prompts: [{ question: questions[0], answer: "" }],
  city: "",
  hide: true,
};
export function progress(d: Draft) {
  const checks: [boolean, number, string][] = [
    [basics.safeParse(d).success, 20, "Add your basic details"],
    [!!d.denomination, 15, "Choose a denomination"],
    [d.intents.length > 0, 15, "Choose an intention"],
    [d.interests.length > 0, 10, "Add an interest"],
    [d.photos.length >= 2, 20, "Add two different photos"],
    [d.prompts.some((p) => !!p.answer.trim()), 15, "Answer one prompt"],
    [!!d.city, 5, "Choose your area"],
  ];
  return {
    score: checks.reduce((s, [ok, n]) => s + (ok ? n : 0), 0),
    nudge: checks.find(([ok]) => !ok)?.[2] ?? "Your profile is complete",
  };
}
