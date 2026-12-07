// Kleiner Helfer zum Bauen von Elementen – immer über Text-Knoten, nie über zusammengesetztes HTML
// (Namen von Gurten und später eigene Notizen des Nutzers sind fremde Texte).

/**
 * @param {string} name   Elementname, z. B. 'button'
 * @param {object} [eigenschaften]  class, text, Attribute; Schlüssel mit „bei“ + Großbuchstabe melden Hörer an (beiClick → 'click')
 * @param {...(Node|string|null|false|undefined)} kinder
 */
export function el(name, eigenschaften = {}, ...kinder) {
    const knoten = document.createElement(name);
    for (const [schluessel, wert] of Object.entries(eigenschaften)) {
        if (wert === null || wert === undefined || wert === false) continue;
        if (schluessel === 'class') knoten.className = wert;
        else if (schluessel === 'text') knoten.textContent = wert;
        else if (/^bei[A-Z]/.test(schluessel)) knoten.addEventListener(schluessel.slice(3).toLowerCase(), wert);
        else knoten.setAttribute(schluessel, wert === true ? '' : String(wert));
    }
    for (const kind of kinder.flat(Infinity)) {              // Listen dürfen beliebig tief verschachtelt sein
        if (kind === null || kind === undefined || kind === false) continue;
        knoten.append(kind instanceof Node ? kind : document.createTextNode(String(kind)));
    }
    return knoten;
}

/** Ersetzt den Inhalt eines Elements. */
export function fuelle(knoten, ...kinder) {
    knoten.replaceChildren(...kinder.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)
        .map((k) => (k instanceof Node ? k : document.createTextNode(String(k)))));
    return knoten;
}

/** Setzt Text nur, wenn er sich geändert hat (schont den Akku bei Aktualisierungen im Sekundentakt). */
export function setzeText(knoten, text) {
    if (knoten.textContent !== text) knoten.textContent = text;
}
