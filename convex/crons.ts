import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("purge-tracking", { minutes: 30 }, internal.tracking.purgeExpired, {});
export default crons;
