import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("expire fishing reservations", { minutes: 30 }, internal.fishing.expireAttempts, {});

export default crons;
