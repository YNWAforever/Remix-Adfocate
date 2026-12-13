// Offline review only. There is no database connection, SQL output or approval switch.
import { brandReleaseReview } from "./release-program.mjs";

if (process.argv.length !== 2) throw new Error("Brand release review accepts no arguments");
const { review } = await brandReleaseReview();
process.stdout.write(JSON.stringify(review, null, 2) + "\n");
