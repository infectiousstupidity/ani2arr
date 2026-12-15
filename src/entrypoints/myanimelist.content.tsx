/** MyAnimeList content entrypoint with early browse startup. */

import "@/shared/styles/content-base.css";
import { runMyAnimeListContent } from "@/content/myanimelist/startup";

export default defineContentScript({
	matches: ["https://myanimelist.net/*"],
	cssInjectionMode: "ui",
	runAt: "document_start",
	main: runMyAnimeListContent,
});
