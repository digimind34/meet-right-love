import { db } from "./index";
async function seed() {
  if (
    !["localhost", "127.0.0.1"].includes(
      new URL(process.env.DATABASE_URL!).hostname,
    ) ||
    process.env.NODE_ENV === "production"
  )
    throw Error("Local database only");
  const denominations = [];
  for (const slug of [
    "RCCG",
    "Winners Chapel",
    "CCC",
    "Catholic",
    "Anglican",
    "Other",
  ])
    denominations.push(
      await db.denomination.upsert({
        where: { slug },
        update: {},
        create: { slug },
      }),
    );
  for (let i = 1; i <= 50; i++) {
    const authId = "fixture-" + i;
    await db.user.upsert({
      where: { authId },
      update: {},
      create: {
        authId,
        dob: new Date("1996-05-10"),
        relProfileuserId: {
          create: {
            displayName: "Demo " + i,
            gender: i % 2 ? "woman" : "man",
            preferences: {},
            city: ["Toronto", "Scarborough", "Mississauga", "Oshawa"][i % 4],
            denominationId: denominations[i % 6].id,
            prompts: [],
          },
        },
      },
    });
  }
  console.log(
    await db.user.count({ where: { authId: { startsWith: "fixture-" } } }),
    "local fixtures",
  );
}
seed().finally(() => db.$disconnect());
