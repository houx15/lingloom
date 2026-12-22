// Property-style test: startup, pull, sign-in, sign-out, slow pulls, failing writes and ratings arrive
// in random orders, and no completed rating or reading is ever lost or downgraded, on the device or in
// the cloud. Seeded, so a failure reproduces from its seed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Rating } from "@/lib/core/fsrs";
import { clearOwnerSnapshots } from "@/lib/ownerSnapshot";
import { useApp, type LibraryEntry } from "@/lib/store";
import type { SyncEngine } from "@/lib/syncEngine";
import { OTHER, T0, USER, apply, finishReading, launch, rate, relaunch, seedCloud, studied, text } from "./sync-harness";
import { createFakeSupabase } from "./fakeSupabase";

const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase", () => ({ get supabase() { return holder.client; } }));

const WORDS = ["chikaku", "mise", "kissaten", "yomu", "daisuki", "takusan", "neru", "daidokoro", "heya", "neko"];
const TYPES = ["R1", "R2", "R3", "K"] as const;
const GRADES = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy];
const RUNS = Number(process.env.SYNC_PROPERTY_RUNS ?? 300);

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Produced = { readings: Set<string>; ratings: Map<string, number> };
let fake: ReturnType<typeof createFakeSupabase>;
let engine: SyncEngine | null = null;

beforeEach(() => {
  fake = createFakeSupabase();
  holder.client = fake.client;
  localStorage.clear();
  clearOwnerSnapshots();
  useApp.getState().reset();
});
afterEach(() => { engine?.stop(); engine = null; });

const localLastReview = (wordId: string, type: string) => {
  const value = useApp.getState().cards.find((item) => item.wordId === wordId && item.type === type)?.card.last_review as string | Date | undefined;
  return value ? new Date(value).getTime() : undefined;
};

describe("random orders of sync and study events", () => {
  it.each(Array.from({ length: RUNS }, (_, run) => run))("seed %i: nothing completed is ever lost or downgraded", async (run) => {
    const random = mulberry32(2026_1221 + run * 7919);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
    let now = T0;
    const trace: string[] = [];

    // The account already holds a coffee reading with five cards; the device is a guest with the same reading.
    seedCloud(fake, USER, studied({ ownerId: USER }));
    fake.db(OTHER).profile = { ...fake.db(OTHER).profile!, onboarded: true };
    apply(studied());
    const produced = new Map<string, Produced>();
    const producedFor = (owner: string) => {
      if (!produced.has(owner)) produced.set(owner, { readings: new Set(), ratings: new Map() });
      return produced.get(owner)!;
    };
    producedFor(USER).readings.add("ja-coffee");
    for (const card of studied().cards) producedFor(USER).ratings.set(`${card.wordId}:${card.type}`, T0);

    // Which guest dataset is on screen (a fresh one after every sign-out) and where each was merged.
    let guestEpoch = 0;
    const guestKey = () => `guest#${guestEpoch}`;
    const mergedInto = new Map<string, string>();
    const visited = new Set<string>();
    useApp.subscribe((_state, old) => {
      const owner = useApp.getState().ownerId;
      if (owner === old.ownerId) return;
      if (owner === null) guestEpoch += 1;                                            // signed out: a fresh guest dataset
      else if (old.ownerId === null) mergedInto.set(`guest#${guestEpoch}`, owner);      // guest data joined an account
    });
    const cloudOnly = new Map<string, Map<string, number>>();
    const datasetKey = () => useApp.getState().ownerId ?? guestKey();
    // Waits for the engine unless the cloud is parked (a slow pull never answers).
    const settle = async () => {
      if (fake.state.held.has("GET profiles")) await new Promise((resolve) => setTimeout(resolve, 10));
      else await engine!.idle();
    };

    const checkLocal = (where: string) => {
      const owner = useApp.getState().ownerId;
      const required: Produced = { readings: new Set(), ratings: new Map() };
      const sources = owner === null ? [guestKey()] : [owner, ...[...mergedInto].filter(([, target]) => target === owner).map(([guest]) => guest)];
      for (const source of sources) {
        const item = produced.get(source);
        if (!item) continue;
        for (const id of item.readings) required.readings.add(id);
        for (const [key, at] of item.ratings) required.ratings.set(key, Math.max(at, required.ratings.get(key) ?? 0));
      }
      const state = useApp.getState();
      const libraryIds = new Set(state.library.map((entry) => entry.textId));
      for (const id of required.readings) expect(libraryIds.has(id), `${where}: reading ${id} missing on the device (owner ${owner}, epoch ${guestEpoch})`).toBe(true);
      for (const [key, at] of required.ratings) {
        const [wordId, type] = key.split(":");
        const local = localLastReview(wordId!, type!);
        expect(local === undefined || local >= at, `${where}: card ${key} downgraded on the device: ${local} < ${at}`).toBe(true);
      }
    };

    const study = async (label: string) => {
      const owner = datasetKey();
      const target = producedFor(owner);
      if (random() < 0.5) {
        const wordId = pick(WORDS);
        const type = pick(TYPES);
        rate(wordId, type, pick(GRADES), now);
        const key = `${wordId}:${type}`;
        target.ratings.set(key, Math.max(now, target.ratings.get(key) ?? 0));
      } else {
        const id = `text-${run}-${now}`;
        finishReading(text(id, `sample-${now}`, "话题", now), [pick(WORDS)], 3);
        target.readings.add(`sample-${now}`);
      }
      checkLocal(`after ${label}`);
    };

    const events = [
      ["study", 5], ["startup", 2], ["pull", 1], ["login", 2], ["logout", 2], ["slow start", 2],
      ["writes fail", 2], ["repair", 2], ["other device", 2], ["cloud unreachable", 1], ["cloud back", 1],
    ] as const;
    const totalWeight = events.reduce((sum, [, weight]) => sum + weight, 0);
    engine = await launch(fake);
    const steps = 8 + Math.floor(random() * 10);
    for (let step = 0; step < steps; step++) {
      now += 60_000 + Math.floor(random() * 5 * 86_400_000);
      let roll = Math.floor(random() * totalWeight);
      let event: (typeof events)[number][0] = events[0]![0];
      for (const [name, weight] of events) { if (roll < weight) { event = name; break; } roll -= weight; }
      trace.push(event);
      const session = fake.state.session?.user.id ?? null;
      switch (event) {
        case "study": await study(event); break;
        case "startup": {
          // While the cloud is unreachable the first pull never answers; the page is usable all the same.
          const unreachable = fake.state.held.has("GET profiles");
          engine = await relaunch(fake, engine, unreachable ? [] : undefined);
          if (unreachable) await new Promise((resolve) => setTimeout(resolve, 10));
          checkLocal(`after ${event}`);
          break;
        }
        case "pull": if (!fake.state.held.has("GET profiles")) await engine!.retryNow(); await settle(); checkLocal(`after ${event}`); break;
        case "login": {
          const target = session ?? pick([USER, OTHER]);
          visited.add(target);
          await fake.signIn(target, `${target}@example.com`);
          await settle();
          checkLocal(`after ${event}`);
          break;
        }
        case "logout": await fake.signOut(); await settle(); checkLocal(`after ${event}`); break;
        case "slow start": {
          // A reload whose first pull is slow, with studying going on while it waits.
          engine?.stop();
          const saved = JSON.parse(JSON.stringify(useApp.getState()));
          useApp.setState({ ...useApp.getInitialState(), ...saved });
          fake.hold("GET profiles");
          engine = await launch(fake, [], { settle: false });
          for (let extra = 0, count = 1 + Math.floor(random() * 2); extra < count; extra++) await study(`${event} (work while the pull waits)`);
          fake.release("GET profiles");
          await engine.idle();
          checkLocal(`after ${event}`);
          break;
        }
        case "writes fail": fake.fail(...pick([["POST user_cards"], ["POST texts"], ["POST daily_activity"], ["POST review_logs"], ["POST user_cards", "POST daily_activity"], ["PATCH profiles"]])); break;
        case "repair": fake.repair(); break;
        case "other device": {
          const wordId = pick(WORDS);
          const type = pick(TYPES);
          const account = session ?? USER;
          fake.cloudRates(account, wordId, type, new Date(now).toISOString(), new Date(now + 5 * 86_400_000).toISOString(), 3);
          // The cloud is now ahead of this device until its next pull; the cloud must never fall back below it.
          const key = `${wordId}:${type}`;
          const elsewhere = cloudOnly.get(account) ?? new Map<string, number>();
          elsewhere.set(key, Math.max(now, elsewhere.get(key) ?? 0));
          cloudOnly.set(account, elsewhere);
          break;
        }
        case "cloud unreachable": fake.fail("GET profiles"); fake.hold("GET profiles"); break;
        case "cloud back": fake.release("GET profiles"); fake.repair(); break;
      }
      checkLocal(`after step ${step} (${event})`);
    }

    // Finale: the cloud is reachable and takes writes again; every account the device used is opened
    // once more, so anything kept on the device (journal or sign-out copy) has had its chance to sync.
    fake.release("GET profiles");
    fake.repair();
    if (fake.state.session) { await engine.retryNow(); await engine.idle(); await engine.flush(); await engine.idle(); }
    const accounts = visited.size ? [...visited] : [];
    for (const account of accounts) {
      if (fake.state.session?.user.id !== account) await fake.signIn(account, `${account}@example.com`);
      await engine!.idle();
      await engine!.retryNow();
      await engine!.idle();
      await engine!.flush();
      await engine!.idle();
      expect(engine!.status().phase, `account ${account} reconciled (events: ${trace.join(" > ")}; last requests: ${fake.state.log.slice(-14).map((entry) => `${entry.method} ${entry.table}`).join(", ")}; fails=${[...fake.state.fail].join("|")}; outbox=${JSON.stringify(useApp.getState().outbox).slice(0, 200)})`).toBe("ready");
      expect(useApp.getState().outbox[account], `account ${account} has nothing pending`).toBeUndefined();
      checkLocal(`after reopening ${account}`);
      const expected: Produced = { readings: new Set(), ratings: new Map() };
      for (const [source, item] of produced) {
        if (source !== account && mergedInto.get(source) !== account) continue;
        for (const id of item.readings) expected.readings.add(id);
        for (const [key, at] of item.ratings) expected.ratings.set(key, Math.max(at, expected.ratings.get(key) ?? 0));
      }
      const db = fake.db(account);
      const cloudTexts = new Set(db.texts.map((row) => String(row.sample_text_id)));
      for (const [key, at] of cloudOnly.get(account) ?? []) expected.ratings.set(key, Math.max(at, expected.ratings.get(key) ?? 0));
      for (const id of expected.readings) expect(cloudTexts.has(id), `seed ${run}: reading ${id} lost in account ${account}; events: ${trace.join(" > ")}; merged: ${JSON.stringify([...mergedInto])}; produced: ${JSON.stringify([...produced].map(([k, v]) => [k, [...v.readings]]))}`).toBe(true);
      for (const [key, at] of expected.ratings) {
        const [wordId, type] = key.split(":");
        const row = db.cards.find((item) => item.word_id === wordId && item.card_type === type);
        const cloud = row ? new Date((row.fsrs_state as { last_review?: string }).last_review!).getTime() : undefined;
        expect(cloud !== undefined && cloud >= at, `seed ${run}: card ${key} lost or downgraded in account ${account}: ${cloud} < ${at}; events: ${trace.join(" > ")}; merged: ${JSON.stringify([...mergedInto])}; produced: ${JSON.stringify([...produced].map(([k, v]) => [k, [...v.readings], [...v.ratings]]))}; cloudOnly: ${JSON.stringify([...(cloudOnly.get(account) ?? [])])}; trace: ${trace.filter((line) => /^(flush|guard)/.test(line)).join(" || ").slice(0, 1800)}; card writes: ${JSON.stringify(fake.state.log.filter((entry) => entry.table === "user_cards").map((entry) => [entry.method, entry.rows.map((row) => `${row.word_id}:${row.card_type}@${(row.fsrs_state as { last_review?: string })?.last_review}`)]))}`).toBe(true);
      }
    }
    const library: LibraryEntry[] = useApp.getState().library;
    expect(Array.isArray(library)).toBe(true);
  });
});
