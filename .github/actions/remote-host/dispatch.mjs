if (process.env.ANIKAI_PAIR_ROLE) await import("./pair.mjs");
else await import("./host.mjs");
