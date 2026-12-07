// Gleichmäßiger Sekundentakt für Uhren. Zahlen und Kurven werden nachgetragen, sobald etwas vom Gurt kommt – das ist nicht
// genau jede Sekunde, und eine Uhr, die sich danach richtet, springt. Dieser Takt ruft fn immer kurz nach einer vollen Sekunde
// seit „bezug“ auf (Beginn der Aufzeichnung, des Liegens, des Stehens).
export function sekundenTakt(bezug, fn) {
    let zeit = null, an = true;
    const plane = () => {
        if (!an) return;
        const bisVoll = 1000 - ((((Date.now() - bezug) % 1000) + 1000) % 1000);
        zeit = setTimeout(() => { if (an) { fn(); plane(); } }, bisVoll + 15);
    };
    plane();
    return () => { an = false; clearTimeout(zeit); };
}
