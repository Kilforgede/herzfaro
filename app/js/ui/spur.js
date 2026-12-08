// Die Spur: ein Papierstreifen mit Raster, auf dem die Kurve liegt – wie bei einem Messschreiber.
// Das Raster ist echt: jedes Kästchen steht für eine feste Zeit und einen festen Wert und hängt an der Uhrzeit.
// Live läuft die Kurve von rechts herein; in der Einzelansicht liegt die ganze Aufzeichnung auf dem Streifen.
// Gezeichnet wird nur, wenn neue Werte kommen (keine Dauer-Animation – schont den Akku).
// Lücken werden nie überbrückt: die Linie bricht ab, in der Einzelansicht liegt dort ein getöntes Band.
// Anfassen oder Überfahren zeigt Zeit und Wert des nächsten Punkts.
import { wertebereich, rasterlinien, naechsterPunkt } from '../kern/skala.js';
import { el } from './dom.js';


export class Spur {
    #o; #behaelter; #leinwand; #bild; #zeiger; #beobachter;
    #punkte = []; #jetzt = 0; #luecken = []; #marken = []; #hinterlegt = []; #bereich = null; #zeigerX = null; #gezeigt = null;

    /**
     * @param {HTMLElement} behaelter  bekommt Leinwand und Zeiger
     * @param {object} o
     * @param {number} o.fensterMs       sichtbare Zeitspanne (änderbar mit setzeFenster)
     * @param {number} o.zeitFein        Abstand der feinen senkrechten Linien in ms
     * @param {number} o.zeitKraeftig    Abstand der kräftigen senkrechten Linien in ms
     * @param {number} o.wertFein        Abstand der feinen waagrechten Linien
     * @param {number} o.wertKraeftig    Abstand der kräftigen waagrechten Linien (dort stehen die Zahlen)
     * @param {number} o.mindestSpanne   kleinste Höhe des Wertebereichs
     * @param {number} o.lueckeMs        größerer Abstand zwischen zwei Punkten gilt als Lücke – die Linie wird unterbrochen
     * @param {string} [o.farbe]         Name der Farbvariable der Kurve
     * @param {(w:number)=>string} o.achsenText  Beschriftung der kräftigen waagrechten Linien
     * @param {(punkt:object, vorMs:number)=>string} o.zeigerText  Text des Zeigers
     * @param {string} o.name            Beschreibung für Vorlese-Programme
     * @param {boolean} [o.endpunkt]     letzten Punkt als Marke zeichnen (live)
     * @param {number} [o.randLinks]     freier Rand links in Bildpunkten, damit die Kurve nicht durch die Achsenzahlen läuft (ganze Aufzeichnung)
     * @param {(t:number)=>string} [o.zeitText]  Uhrzeit an den kräftigen Zeitlinien (Streifen unten)
     * @param {number} [o.markenOben]  feste Höhe des Streifens für Marken-Nummern oben (gleiche Skala über mehrere Kurven)
     * @param {{von:number,bis:number}} [o.bereich]  fester Wertebereich (mehrere Streifen mit gleicher Skala, z. B. je Stunde im Bericht)
     */
    constructor(behaelter, o) {
        this.#o = { farbe: '--spur', endpunkt: true, randLinks: 0, ...o };
        this.#behaelter = behaelter;
        this.#leinwand = el('canvas', { role: 'img', 'aria-label': o.name });
        this.#zeiger = el('div', { class: 'zeiger', hidden: true });
        behaelter.append(this.#leinwand, this.#zeiger);
        this.#bild = this.#leinwand.getContext('2d');

        const bewege = (e) => { this.#zeigerX = e.clientX - this.#leinwand.getBoundingClientRect().left; this._zeichne(); };
        const verlasse = () => { this.#zeigerX = null; this._zeichne(); };
        behaelter.addEventListener('pointerdown', bewege);
        behaelter.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) bewege(e); });
        behaelter.addEventListener('pointerleave', verlasse);
        // o.beiTipp(t): nach dem Loslassen die Zeit des zuletzt gezeigten Punkts (z. B. „EKG hier ansehen“ in der Einzelansicht)
        behaelter.addEventListener('pointerup', (e) => { if (this.#gezeigt !== null) this.#o.beiTipp?.(this.#gezeigt); if (e.pointerType !== 'mouse') verlasse(); });
        behaelter.addEventListener('pointercancel', verlasse);

        this.#beobachter = new ResizeObserver(() => this._zeichne());
        this.#beobachter.observe(behaelter);
    }

    get breite() { return this.#behaelter.clientWidth; }

    /**
     * @param {Array<{t:number,w:number,bruch?:boolean}>} punkte nach Zeit geordnet; bruch = hier beginnt die Linie neu
     * @param {number} jetzt rechter Rand in ms
     * @param {{luecken?:Array<{von:number,bis:number}>, marken?:Array<{t:number}>}} [beiwerk]
     */
    setze(punkte, jetzt, { luecken = [], marken = [], hinterlegt = [] } = {}) {
        this.#punkte = punkte; this.#jetzt = jetzt; this.#luecken = luecken; this.#marken = marken; this.#hinterlegt = hinterlegt;
        this._zeichne();
    }

    setzeFenster(fensterMs, zeitFein, zeitKraeftig) { Object.assign(this.#o, { fensterMs, zeitFein, zeitKraeftig }); }

    entferne() { this.#beobachter.disconnect(); this.#leinwand.remove(); this.#zeiger.remove(); }

    _zeichne() {
        // Farben vom Behälter lesen, nicht vom ganzen Dokument: der Bericht setzt beim Drucken Papierfarben nur für sein Blatt.
        const farbe = (name) => getComputedStyle(this.#behaelter).getPropertyValue(name).trim();
        const o = this.#o, b = this.#bild;
        const breite = this.#behaelter.clientWidth, hoehe = this.#behaelter.clientHeight;
        if (!breite || !hoehe) return;
        const dichte = Math.min(window.devicePixelRatio || 1, 3);
        if (this.#leinwand.width !== Math.round(breite * dichte) || this.#leinwand.height !== Math.round(hoehe * dichte)) {
            this.#leinwand.width = Math.round(breite * dichte);
            this.#leinwand.height = Math.round(hoehe * dichte);
        }
        b.setTransform(dichte, 0, 0, dichte, 0, 0);
        b.clearRect(0, 0, breite, hoehe);

        const von = this.#jetzt - o.fensterMs;
        const sichtbar = this.#punkte.filter((p) => p.t >= von - o.lueckeMs && p.t <= this.#jetzt);
        let min = Infinity, max = -Infinity;
        for (const p of sichtbar) { const u = p.min ?? p.w, o2 = p.max ?? p.w; if (u < min) min = u; if (o2 > max) max = o2; }      // mit Fläche: min…max
        this.#bereich = o.bereich ?? wertebereich(min, max, { schritt: o.wertKraeftig, mindestSpanne: o.mindestSpanne, vorher: this.#bereich });
        const { von: wVon, bis: wBis } = this.#bereich;

        const randRechts = o.endpunkt ? 14 : 0;                    // Platz, damit die Marke des letzten Punkts nicht am Rand klebt
        const nutzbar = breite - randRechts - o.randLinks;
        const x = (t) => breite - randRechts - ((this.#jetzt - t) / o.fensterMs) * nutzbar;
        // Marken-Nummern stehen in einem eigenen Streifen oben (höchstens 3 Reihen); die Kurve liegt darunter und wird nie verdeckt.
        b.font = '400 14px "Atkinson Hyperlegible", system-ui, sans-serif';
        // o.markenOben: fester Streifen (z. B. Stunden-Zeilen mit gleicher Skala – sonst wäre eine Zeile mit Marken niedriger als eine ohne).
        const REIHE = 18, enden = [], reihenHoechstens = o.markenOben ? Math.max(1, Math.floor((o.markenOben - 4) / REIHE)) : 3;
        const markenLage = this.#marken.map((m, i) => ({ m, i, px: Math.round(x(m.t)) + 0.5 })).filter((k) => k.px >= o.randLinks && k.px <= breite).sort((a, c) => a.px - c.px).map((k) => {
            const text = String(k.m.nr ?? k.i + 1), tb = Math.max(18, b.measureText(text).width + 8), kx = Math.min(breite - tb / 2 - 2, Math.max(tb / 2 + 2, k.px));
            let reihe = 0;
            while (reihe < reihenHoechstens - 1 && enden[reihe] !== undefined && enden[reihe] > kx - tb / 2 - 2) reihe++;
            enden[reihe] = Math.max(enden[reihe] ?? -Infinity, kx + tb / 2);
            return { ...k, text, tb, kx, reihe };
        });
        const oben = o.markenOben ?? (markenLage.length ? enden.length * REIHE + 4 : 0);
        // o.zeitText: Uhrzeiten an den kräftigen Zeitlinien in einem Streifen unten (Nutzer 08.12.2026: Stellen genau zuordnen können).
        const unten = o.zeitText ? 17 : 0;
        const y = (w) => hoehe - unten - ((w - wVon) / (wBis - wVon)) * (hoehe - oben - unten);
        const linie = (x1, y1, x2, y2) => { b.beginPath(); b.moveTo(x1, y1); b.lineTo(x2, y2); b.stroke(); };
        const papier = farbe('--papier'), tinte3 = farbe('--tinte-3');

        // Lücken als getöntes Band (mindestens 2 px breit, damit auch kurze sichtbar bleiben).
        b.fillStyle = farbe('--papier-tief');
        for (const l of this.#luecken) {
            const x1 = Math.max(0, x(l.von)), x2 = Math.min(breite, x(l.bis));
            if (x2 > 0 && x1 < breite) b.fillRect(x1, 0, Math.max(2, x2 - x1), hoehe);
        }
        // Hinterlegte Zeiträume (z. B. der EKG-Streifen unter einer Kurve an einer Marke) in der zweiten Kurvenfarbe, blass.
        if (this.#hinterlegt.length) {
            b.fillStyle = farbe('--spur-2'); b.globalAlpha = 0.25;
            // mindestens 5 px breit (um die Mitte), damit auch ein 30-s-Streifen auf einer Kurve über Stunden zu sehen ist
            for (const h of this.#hinterlegt) { const x1 = Math.max(0, x(h.von)), x2 = Math.min(breite, x(h.bis)), w = Math.max(5, x2 - x1); if (x2 > 0 && x1 < breite) b.fillRect((x1 + x2) / 2 - w / 2, 0, w, hoehe); }
            b.globalAlpha = 1;
        }

        // Raster: feine Linien, dann kräftige.
        b.lineWidth = 1;
        b.strokeStyle = farbe('--raster-fein');
        for (const t of rasterlinien(von, this.#jetzt, o.zeitFein)) { const px = Math.round(x(t)) + 0.5; linie(px, 0, px, hoehe); }
        if (o.randLinks) { const px = Math.round(x(von)) + 0.5; b.strokeStyle = farbe('--raster'); linie(px, 0, px, hoehe); b.strokeStyle = farbe('--raster-fein'); }
        for (const w of rasterlinien(wVon, wBis, o.wertFein)) { const py = Math.round(y(w)) + 0.5; linie(0, py, breite, py); }
        b.strokeStyle = farbe('--raster');
        for (const t of rasterlinien(von, this.#jetzt, o.zeitKraeftig)) { const px = Math.round(x(t)) + 0.5; linie(px, 0, px, hoehe); }
        const kraeftig = rasterlinien(wVon, wBis, o.wertKraeftig);
        for (const w of kraeftig) { const py = Math.round(y(w)) + 0.5; linie(0, py, breite, py); }

        // Zahlen an den kräftigen Linien – so viele, wie ohne Gedränge passen; Rand ausgenommen.
        const jede = Math.max(1, Math.ceil(26 / (hoehe / Math.max(1, kraeftig.length - 1))));
        b.font = '400 14px "Atkinson Hyperlegible", system-ui, sans-serif';
        b.textBaseline = 'bottom'; b.textAlign = 'left';
        kraeftig.forEach((w, i) => {
            if (i === 0 || i === kraeftig.length - 1 || i % jede) return;
            const text = o.achsenText(w), py = y(w) - 3, tb = b.measureText(text).width;
            b.fillStyle = papier; b.fillRect(8, py - 15, tb + 6, 16);
            b.fillStyle = tinte3; b.fillText(text, 11, py);
        });

        // Marken des Nutzers: senkrechte Linie mit laufender Nummer (die Texte stehen in der Liste darunter).
        b.textAlign = 'center';
        // Liegen Marken dicht beieinander, stehen die Nummern in bis zu drei Reihen im Streifen oben (sonst überdecken sie sich).
        if (oben) { b.fillStyle = papier; b.fillRect(0, 0, breite, oben - 2); b.strokeStyle = farbe('--raster'); b.lineWidth = 1; linie(0, oben - 1.5, breite, oben - 1.5); }
        // Marke: dünne, durchgehende Linie in Grau und die Nummer in einer abgerundeten Plakette (Nutzer 08.12.2026: „schöner machen“).
        const plakette = (x0, y0, w, h, r) => {
            b.beginPath(); b.moveTo(x0 + r, y0); b.lineTo(x0 + w - r, y0); b.arc(x0 + w - r, y0 + r, r, -Math.PI / 2, 0); b.lineTo(x0 + w, y0 + h - r);
            b.arc(x0 + w - r, y0 + h - r, r, 0, Math.PI / 2); b.lineTo(x0 + r, y0 + h); b.arc(x0 + r, y0 + h - r, r, Math.PI / 2, Math.PI); b.lineTo(x0, y0 + r);
            b.arc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5); b.closePath(); b.fill();
        };
        b.font = '700 12px "Atkinson Hyperlegible", system-ui, sans-serif';
        for (const { px, text, tb, kx, reihe } of markenLage) {
            const kopf = 2 + reihe * REIHE;
            b.strokeStyle = farbe('--tinte-3'); b.globalAlpha = 0.7; b.lineWidth = 1; linie(px, kopf + 15, px, hoehe); b.globalAlpha = 1;
            b.fillStyle = farbe('--tinte-2'); plakette(kx - tb / 2, kopf, tb, 15, 7.5);
            b.fillStyle = papier; b.fillText(text, kx, kopf + 11.5);
        }
        b.font = '400 14px "Atkinson Hyperlegible", system-ui, sans-serif';

        // Geglättete Kurve (kern/skala.js glaette): blasse Fläche vom niedrigsten bis zum höchsten Wert je Abschnitt, darauf das Mittel.
        if (sichtbar.length && sichtbar[0].min !== undefined) {
            b.fillStyle = farbe(o.farbe); b.globalAlpha = 0.22;
            let lauf = [];
            const flaeche = () => {
                if (lauf.length) {
                    const h = lauf.length === 1 ? 1.5 : 0;            // ein einzelner Abschnitt: schmaler Balken statt nichts
                    b.beginPath(); b.moveTo(x(lauf[0].t) - h, y(lauf[0].max));
                    for (const p of lauf) b.lineTo(x(p.t), y(p.max));
                    b.lineTo(x(lauf.at(-1).t) + h, y(lauf.at(-1).max)); b.lineTo(x(lauf.at(-1).t) + h, y(lauf.at(-1).min));
                    for (let k = lauf.length - 1; k >= 0; k--) b.lineTo(x(lauf[k].t), y(lauf[k].min));
                    b.lineTo(x(lauf[0].t) - h, y(lauf[0].min)); b.closePath(); b.fill();
                }
                lauf = [];
            };
            let vor = null;
            for (const p of sichtbar) { if (vor && (p.bruch || p.t - vor.t > o.lueckeMs)) flaeche(); lauf.push(p); vor = p; }
            flaeche();
            b.globalAlpha = 1;
        }

        // Kurve: 2 px, unterbrochen an Lücken.
        b.strokeStyle = farbe(o.farbe);
        b.lineWidth = 2; b.lineJoin = 'round'; b.lineCap = 'round';
        b.beginPath();
        let vorher = null;
        for (const p of sichtbar) {
            if (!vorher || p.bruch || p.t - vorher.t > o.lueckeMs) b.moveTo(x(p.t), y(p.w)); else b.lineTo(x(p.t), y(p.w));
            vorher = p;
        }
        b.stroke();

        if (unten) {
            b.fillStyle = papier; b.fillRect(0, hoehe - unten, breite, unten);
            b.strokeStyle = farbe('--raster'); b.lineWidth = 1; linie(0, hoehe - unten + 0.5, breite, hoehe - unten + 0.5);
            b.font = '400 12px "Atkinson Hyperlegible", system-ui, sans-serif'; b.textAlign = 'center'; b.textBaseline = 'bottom'; b.fillStyle = tinte3;
            let frei = o.randLinks;
            for (const t of rasterlinien(von, this.#jetzt, o.zeitKraeftig)) {
                const text = o.zeitText(t, o.zeitKraeftig < 60_000), tb = b.measureText(text).width, px = x(t);      // unter einer Minute mit Sekunden
                if (px - tb / 2 < frei + 6 || px + tb / 2 > breite - 2) continue;      // kein Gedränge, nichts abgeschnitten
                linie(Math.round(px) + 0.5, hoehe - unten, Math.round(px) + 0.5, hoehe - unten + 3);
                b.fillText(text, px, hoehe - 1); frei = px + tb / 2;
            }
            b.font = '400 14px "Atkinson Hyperlegible", system-ui, sans-serif';
        }

        const punktMarke = (p, radius) => {
            b.fillStyle = papier; b.beginPath(); b.arc(x(p.t), y(p.w), radius + 2, 0, Math.PI * 2); b.fill();
            b.fillStyle = farbe(o.farbe); b.beginPath(); b.arc(x(p.t), y(p.w), radius, 0, Math.PI * 2); b.fill();
        };
        const letzter = sichtbar.at(-1);
        if (o.endpunkt && letzter && this.#jetzt - letzter.t <= o.lueckeMs) punktMarke(letzter, 5);

        // Zeiger: nächster Punkt zur Fingerposition.
        const i = this.#zeigerX === null ? -1 : naechsterPunkt(sichtbar, this.#jetzt - ((breite - randRechts - this.#zeigerX) / nutzbar) * o.fensterMs);
        if (i < 0) { this.#zeiger.hidden = true; this.#gezeigt = null; return; }
        const p = sichtbar[i], px = x(p.t);
        this.#gezeigt = p.t;
        b.strokeStyle = farbe('--tinte'); b.lineWidth = 1;
        linie(Math.round(px) + 0.5, 0, Math.round(px) + 0.5, hoehe);
        punktMarke(p, 5);
        this.#zeiger.hidden = false;
        this.#zeiger.textContent = o.zeigerText(p, this.#jetzt - p.t);
        const halb = this.#zeiger.offsetWidth / 2;
        this.#zeiger.style.left = Math.min(breite - halb - 6, Math.max(halb + 6, px)) + 'px';
    }
}
