import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("purge-tracking", { minutes: 30 }, internal.tracking.purgeExpired, {});
crons.interval("rollup-tracking", { minutes: 5 }, internal.tracking.rollupRecent, {});
export default crons;
