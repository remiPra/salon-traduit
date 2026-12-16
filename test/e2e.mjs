// Test de bout en bout en simulation : deux onglets, faux micro/caméra de Chrome.
import { chromium } from "playwright-core";
const BASE = process.env.BASE || "http://127.0.0.1:8760";
const navigateur = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const ctx1 = await navigateur.newContext({ viewport: { width: 390, height: 844 } });
const ctx2 = await navigateur.newContext({ viewport: { width: 1280, height: 800 } });
const a = await ctx1.newPage(), b = await ctx2.newPage();
for (const p of [a, b]) p.on("pageerror", (e) => console.log("ERREUR PAGE", e.message));
await a.goto(BASE); await a.click("#creer"); await a.waitForURL(/salon=/);
await a.fill("#nom", "Rémi"); await a.selectOption("#langue", "fr"); await a.click("#entrer");
const lien = await a.inputValue("#lien");
await b.goto(lien); await b.fill("#nom", "Anna"); await b.selectOption("#langue", "en"); await b.click("#entrer");
await b.waitForSelector(".fil li .trad:not(:empty)", { timeout: 20000 });
await a.waitForSelector(".fil li .trad:not(:empty)", { timeout: 20000 });
await a.waitForTimeout(3000);
const fil = async (p) => p.$$eval(".fil li", (l) => l.map((x) => x.innerText.replace(/\n/g, " | ")));
console.log("A (Rémi, fr):", await fil(a)); console.log("B (Anna, en):", await fil(b));
console.log("Vidéo chez A :", await a.$eval("#v-autre", (v) => v.videoWidth), "px ; chez B :", await b.$eval("#v-autre", (v) => v.videoWidth), "px");
console.log("Débordement 390px :", await a.evaluate(() => document.documentElement.scrollWidth > 390));
await a.screenshot({ path: "controle/a-390.png", fullPage: true }); await b.screenshot({ path: "controle/b-1280.png", fullPage: true });
await navigateur.close();
