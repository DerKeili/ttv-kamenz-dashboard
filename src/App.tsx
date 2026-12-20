import React, { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { createPortal } from "react-dom";
import logoKlein from "./logo-klein.png";
import logoM1 from "./logo-m1.png";
import logoM2 from "./logo-m2.png";
import logoM3 from "./logo-m3.png";

// Jede Mannschaft hat ihr eigenes Logo. Zugeordnet wird über die Rangstufe,
// damit es auch stimmt, wenn eine Mannschaft mal umbenannt wird.
const MANNSCHAFTS_LOGOS = { 1: logoM1, 2: logoM2, 3: logoM3 };

function logoFuerMannschaft(mannschaft) {
  return MANNSCHAFTS_LOGOS[mannschaft?.hierarchie_stufe] ?? null;
}
import {
  LayoutDashboard, Table2, CalendarDays, Users, MessageSquare,
  Settings, Bell, ChevronRight, Check, X, HelpCircle, Cake,
  Trophy, AlertTriangle, Vote, GraduationCap, Menu, LogOut, ShieldCheck, Award,
  UserPlus, KeyRound, Eye, EyeOff, Plus, Pencil, Trash2, CalendarPlus, Send, ArrowLeft, Shield, Sparkles,
  CalendarClock, Clock, Newspaper, Lock, Unlock, Mail, FileText, TrendingUp, ChevronDown, Thermometer, Loader2, Printer
} from "lucide-react";

/* ------------------------------------------------------------------
   TTV 97 Kamenz e.V. — Die 3. Mannschaft
   Echte Supabase-Anbindung: Auth, Rollen, Tabelle, Kader, Kalender,
   Spielerplanung. Keine Testdaten mehr — alles kommt aus der Datenbank.
   Läuft nur in einem echten React-Build (npm install @supabase/supabase-js),
   nicht in der reinen Chat-Vorschau.
------------------------------------------------------------------- */

// Diese beiden Werte sind bewusst öffentlich im Frontend – die eigentliche
// Absicherung passiert über Row Level Security in Supabase, nicht über Geheimhaltung.
const SUPABASE_URL = "https://oskplsznrhpcfvoogcup.supabase.co";

const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9za3Bsc3pucmhwY2Z2b29nY3VwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMyNzU3NzksImV4cCI6MjA5ODg1MTc3OX0.x8aWcUz2MNLjfy_YZ4RvQtk6zWbHlvmrMdTrBPC0pFs";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const COLORS = {
  petrolDark: "#0F2E2A",
  petrol: "#1B5951",
  petrolLight: "#2E7A6E",
  orange: "#E2632B",
  orangeDeep: "#B84A1C",
  anthracite: "#26251F",
  paper: "#F8F6F1",
  // Eigene Farbwelt für Terminkonflikte — bewusst NICHT orange,
  // damit "Terminüberschneidung" nie mit "zu wenige Zusagen" verwechselt wird.
  konflikt: "#5B4B9E",
  konfliktDunkel: "#3D3272",
  konfliktHell: "#ECE9F7",
};

/* ---------- Hilfsfunktionen ---------- */

// Sortiert Mannschaften zuverlässig nach Rangstufe (1 = höchste Mannschaft), egal was die DB liefert
const LEITER_RAENGE = ["Mannschaftsführer", "stellv. Mannschaftsführer"];

const ABWESENHEIT_STIL = {
  krank: { background: "#FBE2DA", color: "#A33B12", kuerzel: "krank" },
  urlaub: { background: "#E3E0F3", color: "#4A3E8C", kuerzel: "Urlaub" },
  sonstiges: { background: "#EDEDEA", color: "#6B6B66", kuerzel: "abwesend" },
};

// Liegt der Spieltag hinter uns? Verglichen wird tageweise, ein Spiel am
// Abend gilt also den ganzen Tag über noch als anstehend.
function spielVorbei(spiel) {
  const termin = effektivesSpielDatum(spiel);
  if (!termin) return false;
  return tagesSchluessel(termin) < tagesSchluessel(new Date());
}

// Fällt der Spieler an diesem Tag aus? Verglichen wird auf Tagesebene, damit
// die Uhrzeit des Spiels keine Rolle spielt.
function abwesenheitFuer(abwesenheiten, spielerId, datum) {
  if (!datum || !abwesenheiten) return null;
  const tag = tagesSchluessel(datum);
  return (
    abwesenheiten.find((a) => a.spieler_id === spielerId && a.von <= tag && a.bis >= tag) ?? null
  );
}

// Ist der Nutzer Mannschaftsführer oder stellv. Mannschaftsführer (irgendeiner Mannschaft)?
function istTeamLeiter(profil) {
  return LEITER_RAENGE.includes(profil?.rang);
}

// Darf der Nutzer Inhalte für GENAU diese Mannschaft verwalten (anlegen/bearbeiten/aktualisieren)?
function darfMannschaftVerwalten(profil, mannschaftId) {
  if (!mannschaftId) return !!profil?.ist_admin;
  return !!profil?.ist_admin || (istTeamLeiter(profil) && profil?.mannschaft_id === mannschaftId);
}

// Turniere sind mannschaftsübergreifend -> Admin oder irgendein Team-Leiter darf verwalten
function darfTurniereVerwalten(profil) {
  return !!profil?.ist_admin || istTeamLeiter(profil);
}

function mehrheitSaetze(saetzeProSpiel) {
  return Math.ceil(saetzeProSpiel / 2);
}

function berechneMatchAusSaetzen(saetze) {
  let a = 0, b = 0;
  saetze.forEach((s) => {
    if (Number(s.a) > Number(s.b)) a++;
    else if (Number(s.b) > Number(s.a)) b++;
  });
  return { saetze_a: a, saetze_b: b };
}

// Ein Satz ist erst abgeschlossen, wenn eine Seite mind. 11 Punkte UND mind. 2 Punkte Vorsprung hat
function istSatzGueltig(satz) {
  const a = Number(satz.a), b = Number(satz.b);
  if (satz.a === "" || satz.b === "" || Number.isNaN(a) || Number.isNaN(b)) return false;
  return Math.max(a, b) >= 11 && Math.abs(a - b) >= 2;
}

// Rangfolge im Vereinsturnier: erst die Spielgewinne, bei Gleichstand die Buchholz-Zahl (Summe der Siege aller bisherigen
// Gegner), erst danach die Sätze und zuletzt die Punkte (Bälle)
function vergleichRang(x, y) {
  return y.siege - x.siege ||
    (y.buchholz ?? 0) - (x.buchholz ?? 0) ||
    (y.saetzeFuer - y.saetzeGegen) - (x.saetzeFuer - x.saetzeGegen) ||
    (y.ballFuer - y.ballGegen) - (x.ballFuer - x.ballGegen);
}

function zufaelligMischen(liste) {
  const kopie = [...liste];
  for (let i = kopie.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [kopie[i], kopie[j]] = [kopie[j], kopie[i]];
  }
  return kopie;
}

// Wer in Siegen, Buchholz, Sätzen und Punkten exakt gleichauf liegt, wird untereinander ausgelost
function gleichstandMischen(rangliste) {
  const ergebnis = [];
  let gruppe = [];
  rangliste.forEach((s, i) => {
    if (i > 0 && vergleichRang(rangliste[i - 1], s) !== 0) {
      ergebnis.push(...zufaelligMischen(gruppe));
      gruppe = [];
    }
    gruppe.push(s);
  });
  ergebnis.push(...zufaelligMischen(gruppe));
  return ergebnis;
}

// Sucht eine Paarung von oben nach unten, in der niemand gegen einen bereits gespielten Gegner antritt.
// Platz 1 spielt gegen den nächsten Platz, gegen den er noch nicht gespielt hat, dann kommt der nächste ungepaarte
// Platz dran. Geht das am Ende nicht auf, wird weiter oben umgestellt (Zurückgehen), statt eine Wiederholung zu setzen.
function paarungOhneWiederholung(reihe, bereitsGespielt) {
  let schritte = 0;
  const schluessel = (a, b) => [a.id, b.id].sort().join("|");
  function suche(rest) {
    if (rest.length === 0) return [];
    if (++schritte > 200000) return null;
    const [erster, ...uebrig] = rest;
    for (let i = 0; i < uebrig.length; i++) {
      if (bereitsGespielt.has(schluessel(erster, uebrig[i]))) continue;
      const ergebnis = suche(uebrig.filter((_, j) => j !== i));
      if (ergebnis) return [[erster, uebrig[i]], ...ergebnis];
    }
    return null;
  }
  return suche(reihe);
}

// Notlösung, wenn es keine Paarung ohne Wiederholung mehr gibt: von oben nach unten, Wiederholung nur wo nötig
function paarungMitWiederholung(reihe, bereitsGespielt) {
  const rest = [...reihe];
  const paarungen = [];
  while (rest.length > 1) {
    const erster = rest.shift();
    let idx = rest.findIndex((p) => !bereitsGespielt.has([erster.id, p.id].sort().join("|")));
    if (idx === -1) idx = 0;
    paarungen.push([erster, rest.splice(idx, 1)[0]]);
  }
  return paarungen;
}

/* Schweizer System für das Vereinsturnier.
   rangliste: Teilnehmer in Tabellenreihenfolge (Platz 1 zuerst), jeweils mit id.
   erstesRunde: Runde 1 hat noch keine Tabelle — dort wird gelost.
   lpzVon(id): LPZ des Spielers (fehlende LPZ zählt als 0, also als schwächster Spieler).
   Freilos bei ungerader Zahl: in Runde 1 der Spieler mit der niedrigsten LPZ, danach der Letzte der Tabelle.
   Wer schon ein Freilos hatte, bekommt kein zweites. */
function schweizerPaarung(rangliste, bereitsGespielt, bereitsFreilos, erstesRunde = false, lpzVon = () => 0) {
  const reihe = erstesRunde ? zufaelligMischen(rangliste) : gleichstandMischen(rangliste);
  const hinweise = [];

  if (reihe.length % 2 === 0) {
    let paarungen = paarungOhneWiederholung(reihe, bereitsGespielt);
    if (!paarungen) {
      paarungen = paarungMitWiederholung(reihe, bereitsGespielt);
      hinweise.push("Es gibt keine Paarung ohne Wiederholung mehr — mindestens ein Spiel steht deshalb ein zweites Mal an.");
    }
    return { paarungen, freilos: null, hinweise };
  }

  // Ungerade Zahl: Freilos-Anwärter in der Reihenfolge, in der sie dran sind
  const anwaerter = erstesRunde
    ? zufaelligMischen(reihe).sort((a, b) => (Number(lpzVon(a.id)) || 0) - (Number(lpzVon(b.id)) || 0))
    : [...reihe].reverse();
  const berechtigt = anwaerter.filter((s) => !bereitsFreilos.has(s.id));
  if (berechtigt.length === 0) {
    return { paarungen: [], freilos: null, hinweise, fehler: "Alle Teilnehmer hatten schon ein Freilos — eine weitere Runde ist bei dieser Teilnehmerzahl nicht mehr möglich." };
  }
  for (const kandidat of berechtigt) {
    const rest = reihe.filter((s) => s.id !== kandidat.id);
    const paarungen = paarungOhneWiederholung(rest, bereitsGespielt);
    if (paarungen) return { paarungen, freilos: kandidat, hinweise };
  }
  const kandidat = berechtigt[0];
  hinweise.push("Es gibt keine Paarung ohne Wiederholung mehr — mindestens ein Spiel steht deshalb ein zweites Mal an.");
  return { paarungen: paarungMitWiederholung(reihe.filter((s) => s.id !== kandidat.id), bereitsGespielt), freilos: kandidat, hinweise };
}

function berechneEinzelTabelle(teilnehmerIds, spiele, spielerNamen) {
  const stats = {};
  teilnehmerIds.forEach((id) => {
    stats[id] = { id, name: spielerNamen[id] ?? "?", siege: 0, niederlagen: 0, saetzeFuer: 0, saetzeGegen: 0, ballFuer: 0, ballGegen: 0, gegner: [], buchholz: 0 };
  });
  spiele.filter((s) => s.gespielt).forEach((s) => {
    if (s.ist_freilos) {
      const id = s.spieler_a_id ?? s.spieler_b_id;
      if (stats[id]) stats[id].siege += 1;
      return;
    }
    const a = stats[s.spieler_a_id], b = stats[s.spieler_b_id];
    if (!a || !b) return;
    a.saetzeFuer += s.saetze_a; a.saetzeGegen += s.saetze_b;
    b.saetzeFuer += s.saetze_b; b.saetzeGegen += s.saetze_a;
    (s.saetze || []).forEach((set) => { a.ballFuer += Number(set.a); a.ballGegen += Number(set.b); b.ballFuer += Number(set.b); b.ballGegen += Number(set.a); });
    if (s.saetze_a > s.saetze_b) { a.siege++; b.niederlagen++; } else { b.siege++; a.niederlagen++; }
    a.gegner.push(s.spieler_b_id); b.gegner.push(s.spieler_a_id);
  });
  const liste = Object.values(stats);
  // Buchholz-Zahl: Summe der Siege aller Gegner, gegen die der Spieler gespielt hat (ein Freilos hat keinen Gegner)
  liste.forEach((st) => { st.buchholz = st.gegner.reduce((summe, g) => summe + (stats[g]?.siege ?? 0), 0); });
  // Rangfolge: Spielgewinne, bei Gleichstand Buchholz, danach Sätze und Punkte. Ein Freilos zählt als Spielgewinn ohne Sätze und Punkte.
  liste.sort(vergleichRang);
  return liste;
}

function berechneDoppelTabelle(paare, spiele) {
  const stats = {};
  paare.forEach((p) => { stats[p.id] = { id: p.id, name: p.name, siege: 0, niederlagen: 0, saetzeFuer: 0, saetzeGegen: 0, ballFuer: 0, ballGegen: 0, gegner: [], buchholz: 0 }; });
  spiele.filter((s) => s.gespielt && !s.ist_freilos).forEach((s) => {
    const a = stats[s.paar_a_id], b = stats[s.paar_b_id];
    if (!a || !b) return;
    a.gegner.push(s.paar_b_id); b.gegner.push(s.paar_a_id);
    a.saetzeFuer += s.saetze_a; a.saetzeGegen += s.saetze_b;
    b.saetzeFuer += s.saetze_b; b.saetzeGegen += s.saetze_a;
    (s.saetze || []).forEach((set) => { a.ballFuer += Number(set.a); a.ballGegen += Number(set.b); b.ballFuer += Number(set.b); b.ballGegen += Number(set.a); });
    if (s.saetze_a > s.saetze_b) { a.siege++; b.niederlagen++; } else { b.siege++; a.niederlagen++; }
  });
  const liste = Object.values(stats);
  liste.forEach((st) => { st.buchholz = st.gegner.reduce((summe, g) => summe + (stats[g]?.siege ?? 0), 0); });
  liste.sort(vergleichRang);
  return liste;
}

function sortiereMannschaften(liste) {
  return [...(liste ?? [])].sort((a, b) => (a.hierarchie_stufe ?? 999) - (b.hierarchie_stufe ?? 999));
}

/* ---------- Automatische Aktualisierung (Tabelle & Ergebnisse) ----------
   Beim Öffnen des Reiters bzw. beim Wechsel der Mannschaft/Runde wird automatisch
   beim Verband nachgeschaut. Damit nicht bei jedem Tab-Wechsel neu gescrapt wird,
   merken wir uns pro Saison/Runde den Zeitpunkt des letzten Abrufs (nur im Speicher,
   gilt also für die aktuelle Sitzung). Der Button erzwingt weiterhin sofort. */
const AUTO_AKTUALISIEREN_INTERVALL_MS = 10 * 60 * 1000; // 10 Minuten
const letzteAutoAktualisierung = new Map();

function autoAktualisierungFaellig(schluessel) {
  const zuletzt = letzteAutoAktualisierung.get(schluessel);
  return !zuletzt || Date.now() - zuletzt > AUTO_AKTUALISIEREN_INTERVALL_MS;
}

function autoAktualisierungMerken(schluessel) {
  letzteAutoAktualisierung.set(schluessel, Date.now());
}

function letzterAbrufZeitpunkt(schluessel) {
  const zuletzt = letzteAutoAktualisierung.get(schluessel);
  return zuletzt ? new Date(zuletzt) : null;
}

/* ---------- Spielverlegung ----------
   Das vom Verband gemeldete Datum bleibt in `datum` unangetastet, damit ein
   erneuter Spielplan-Abruf nichts überschreibt. Eine Verlegung wird separat in
   `verlegt` und `verlegt_auf` geführt. Überall, wo es um den tatsächlichen
   Termin geht, wird das effektive Datum verwendet. */

function effektivesSpielDatum(spiel) {
  return spiel?.verlegt_auf ?? spiel?.datum ?? null;
}

// Spiele nach ihrem tatsächlichen Termin ordnen: Ein verlegtes Spiel gehört dorthin, wo es jetzt stattfindet —
// nicht dorthin, wo es ursprünglich stand. (Die Datenbank kann nur nach dem ursprünglichen Datum sortieren.)
function nachTermin(spiele) {
  const zeit = (s) => {
    const t = new Date(effektivesSpielDatum(s) ?? 0).getTime();
    return Number.isFinite(t) ? t : 0;
  };
  return [...(spiele ?? [])].sort((a, b) => zeit(a) - zeit(b));
}

// Das nächste anstehende Spiel (nach dem tatsächlichen Termin, nicht nach dem ursprünglichen)
function naechstesAnstehendesSpiel(spiele) {
  const jetzt = Date.now();
  return nachTermin(spiele).find((s) => new Date(effektivesSpielDatum(s) ?? 0).getTime() >= jetzt) ?? null;
}

// Verlegt UND der ursprüngliche Termin ist bekannt — nur dann gibt es etwas durchzustreichen.
// Bei vom Verband verlegten Spielen ohne bekannten alten Termin sind datum und verlegt_auf gleich.
function verlegungMitAltemTermin(spiel) {
  return (
    Boolean(spiel?.verlegt && spiel?.verlegt_auf && spiel?.datum) &&
    Math.abs(new Date(spiel.verlegt_auf).getTime() - new Date(spiel.datum).getTime()) >= 60000
  );
}

// Wurde die Verlegung vom Verband (TischtennisLive) gemeldet — nicht in der App eingetragen?
function vomVerbandVerlegt(spiel) {
  return Boolean(spiel?.verlegt) && spiel?.verlegt_grund === "Vom Verband verlegt";
}

// Solange kein Ersatztermin feststeht, kann sich niemand eintragen
function spielGesperrt(spiel) {
  return Boolean(spiel?.verlegt) && !spiel?.verlegt_auf;
}

function wochentagLang(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("de-DE", { weekday: "short" });
}

function uhrzeit(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  // Ohne hinterlegte Anspielzeit steht in der Datenbank Mitternacht — dann lieber nichts anzeigen
  if (d.getHours() === 0 && d.getMinutes() === 0) return "";
  return d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr";
}

function formatDatumZeit(iso) {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("de-DE", {
    weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }) + " Uhr";
}

function formatDatum(iso) {
  if (!iso) return "–";
  return new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/* ---------- Schichtplan ----------
   Spieler können eine wiederkehrende Schichtrotation hinterlegen (z. B. Woche 1 Früh,
   Woche 2 Spät, Woche 3 Nacht). Aus der Startwoche und der Rotationslänge lässt sich
   für jedes beliebige Datum die Schicht ausrechnen. */
const SCHICHT_OPTIONEN = ["Frühschicht", "Spätschicht", "Nachtschicht", "Tagschicht", "Frei"];

const SCHICHT_STIL = {
  "Frühschicht": { background: "#FFF1D6", color: "#8A6100", kuerzel: "Früh" },
  "Spätschicht": { background: "#FBE2DA", color: COLORS.orangeDeep, kuerzel: "Spät" },
  "Nachtschicht": { background: "#E3E0F3", color: COLORS.konfliktDunkel, kuerzel: "Nacht" },
  "Tagschicht": { background: "#E4F2EE", color: COLORS.petrol, kuerzel: "Tag" },
  "Frei": { background: "#F1F1EF", color: "#777", kuerzel: "Frei" },
};

// Montag 00:00 der Woche, in der das Datum liegt
function wochenStart(datum) {
  const d = new Date(datum);
  if (isNaN(d)) return null;
  const versatz = (d.getDay() + 6) % 7; // Montag = 0
  d.setDate(d.getDate() - versatz);
  d.setHours(0, 0, 0, 0);
  return d;
}

function schichtFuerDatum(spieler, datum) {
  const rotation = spieler?.schicht_rotation;
  if (!Array.isArray(rotation) || rotation.length === 0) return null;
  if (!spieler?.schicht_referenzwoche || !datum) return null;
  const start = wochenStart(spieler.schicht_referenzwoche);
  const ziel = wochenStart(datum);
  if (!start || !ziel) return null;
  const wochen = Math.round((ziel.getTime() - start.getTime()) / (7 * 24 * 60 * 60 * 1000));
  const index = ((wochen % rotation.length) + rotation.length) % rotation.length;
  return rotation[index] ?? null;
}

// Darf ich die Schicht dieses Spielers sehen? (eigene immer, fremde nur bei Freigabe)
function schichtSichtbarFuer(spieler, profil) {
  return spieler?.id === profil?.id || spieler?.schicht_sichtbar === true;
}

// Hat die Person heute Geburtstag? (Jahr spielt keine Rolle)
function hatHeuteGeburtstag(person) {
  if (!person?.geburtstag) return false;
  const gd = new Date(person.geburtstag);
  const heute = new Date();
  return gd.getDate() === heute.getDate() && gd.getMonth() === heute.getMonth();
}

function naechsterGeburtstag(spielerListe) {
  if (!spielerListe || spielerListe.length === 0) return null;
  const heute = new Date();
  // Auf Mitternacht setzen, damit der heutige Geburtstag den ganzen Tag stehen bleibt
  const heuteBeginn = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate());
  const mitTag = spielerListe
    .filter((s) => s.geburtstag)
    .map((s) => {
      const gd = new Date(s.geburtstag);
      let next = new Date(heute.getFullYear(), gd.getMonth(), gd.getDate());
      if (next < heuteBeginn) next = new Date(heute.getFullYear() + 1, gd.getMonth(), gd.getDate());
      // Alter am nächsten Geburtstag. Nur sinnvoll, wenn das Geburtsjahr
      // gepflegt ist — manche Einträge haben nur Tag und Monat.
      const jahr = gd.getFullYear();
      const wirdAlt = jahr > 1900 ? next.getFullYear() - jahr : null;
      return { ...s, next, wirdAlt, istHeute: next.getTime() === heuteBeginn.getTime() };
    });
  mitTag.sort((a, b) => a.next - b.next);
  return mitTag[0] ?? null;
}

/* ---------- Wiederkehrende Bauteile: geneigte "Tischplatten"-Karte ---------- */

function TiltCard({ children, className = "", tone = "petrol" }) {
  const bg =
    tone === "petrol"
      ? `linear-gradient(135deg, ${COLORS.petrolLight}, ${COLORS.petrol} 60%, ${COLORS.petrolDark})`
      : tone === "orange"
      ? `linear-gradient(135deg, #F0895C, ${COLORS.orange} 55%, ${COLORS.orangeDeep})`
      : "#fff";
  return (
    <div
      className={`relative ${className}`}
      style={{
        background: bg,
        clipPath: "polygon(0 14px, 14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%)",
      }}
    >
      {children}
    </div>
  );
}

function SectionLabel({ icon: Icon, children }) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <Icon size={16} style={{ color: COLORS.orange }} />
      <h3 className="uppercase tracking-wide text-xs font-semibold" style={{ color: COLORS.anthracite, fontFamily: "Oswald, sans-serif", letterSpacing: "0.08em" }}>
        {children}
      </h3>
    </div>
  );
}

function Leerzustand({ text }) {
  return <p className="text-sm text-gray-400 py-4 text-center">{text}</p>;
}

// supabase-js zeigt bei Edge-Function-Fehlern standardmäßig nur "non-2xx status code" an.
// Diese Funktion liest die eigentliche Fehlermeldung aus der Antwort der Funktion aus.
async function echteFehlermeldung(error, data) {
  if (data?.error) return data.error;
  if (error?.context && typeof error.context.json === "function") {
    try {
      const body = await error.context.json();
      if (body?.error) return body.error;
    } catch (_) {
      // Antwort war kein JSON – dann bleibt die generische Meldung
    }
  }
  return error?.message ?? "Unbekannter Fehler";
}

// Woher die Daten kommen — damit man nach dem Aktualisieren sieht, ob sie aktuell sind und aus welcher Quelle
const QUELLEN_NAMEN = {
  xml: "TischtennisLive (XML-Schnittstelle)",
  ical: "Kalender-Export von TischtennisLive",
  vereinsseite: "Vereinsseite ttv97-kamenz.de",
  webseite: "Webseite von TischtennisLive",
};

function abrufStatus(data) {
  const jetzt = new Date();
  const datum = jetzt.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
  const uhr = jetzt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  const quelle = QUELLEN_NAMEN[data?.quelle];
  return {
    text: `Aktuell — abgerufen am ${datum} um ${uhr} Uhr${quelle ? ` · Quelle: ${quelle}` : ""}${typeof data?.neu === "number" && data.neu > 0 ? ` · ${data.neu === 1 ? "1 neuer Bericht" : `${data.neu} neue Berichte`}` : ""}`,
    hinweise: Array.isArray(data?.hinweise) ? data.hinweise : [],
    ersatz: Boolean(quelle) && data?.quelle !== "xml",
  };
}

function AbrufStatus({ status }) {
  if (!status) return null;
  return (
    <div className="text-xs space-y-0.5">
      <p style={{ color: COLORS.petrol }}>
        <span className="font-bold">✓</span> {status.text}
      </p>
      {status.ersatz && status.hinweise.length > 0 && (
        <p className="text-gray-500">Die Hauptquelle war nicht nutzbar, deshalb wurde eine Ersatzquelle verwendet. Die Daten sind trotzdem aktuell.</p>
      )}
      {status.hinweise.map((h) => (
        <p key={h} className="text-gray-500">Hinweis: {h}</p>
      ))}
    </div>
  );
}

/* ---------- Login ---------- */

const APP_ADRESSE = "https://derkeili.github.io/ttv-kamenz-dashboard/";

function PasswortVergessen({ onZurueck }) {
  const [email, setEmail] = useState("");
  const [gesendet, setGesendet] = useState(false);
  const [ladend, setLadend] = useState(false);
  const [fehler, setFehler] = useState(null);

  async function anfordern() {
    setFehler(null);
    if (!email.trim()) return setFehler("Bitte deine E-Mail-Adresse eingeben.");
    setLadend(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: APP_ADRESSE });
    setLadend(false);
    // Aus Datenschutzgründen bestätigen wir immer gleich — sonst ließe sich hier
    // durchprobieren, welche E-Mail-Adressen im Verein hinterlegt sind.
    if (error && !error.message.toLowerCase().includes("user")) {
      setFehler(error.message);
      return;
    }
    setGesendet(true);
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6"
      style={{ background: `radial-gradient(circle at 30% 20%, ${COLORS.petrol}, ${COLORS.petrolDark})`, fontFamily: "Inter, sans-serif" }}
    >
      <div className="w-full max-w-sm">
        <TiltCard tone="paper" className="p-8 shadow-2xl">
          <h1 className="text-lg font-bold text-center mb-2" style={{ color: COLORS.petrolDark, fontFamily: "Oswald, sans-serif" }}>
            PASSWORT VERGESSEN
          </h1>

          {gesendet ? (
            <>
              <p className="text-sm text-gray-600 mb-4">
                Wenn für diese Adresse ein Zugang besteht, ist die E-Mail unterwegs. Darin findest du einen Link,
                über den du dir ein neues Passwort vergeben kannst. Der Link gilt eine Stunde.
              </p>
              <p className="text-xs text-gray-500 mb-4">
                Nichts angekommen? Schau bitte im Spam-Ordner nach oder wende dich an deinen Mannschaftsführer —
                er kann dir ein neues Passwort einrichten.
              </p>
              <button onClick={onZurueck} className="w-full py-2.5 rounded-md text-white font-semibold text-sm" style={{ background: COLORS.orange, fontFamily: "Oswald, sans-serif" }}>
                ZURÜCK ZUR ANMELDUNG
              </button>
            </>
          ) : (
            <>
              <p className="text-sm text-gray-600 mb-4">
                Gib die E-Mail-Adresse ein, mit der du in der App angemeldet bist. Du bekommst dann einen Link zum Zurücksetzen.
              </p>
              <label className="block text-xs font-medium mb-1" style={{ color: COLORS.anthracite }}>E-Mail</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && anfordern()}
                className="w-full border rounded-md px-3 py-2 mb-3 text-sm"
                placeholder="deine@adresse.de"
              />
              {fehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
              <button
                onClick={anfordern}
                disabled={ladend}
                className="w-full py-2.5 rounded-md text-white font-semibold text-sm"
                style={{ background: COLORS.orange, fontFamily: "Oswald, sans-serif", opacity: ladend ? 0.6 : 1 }}
              >
                {ladend ? "SENDE…" : "LINK ANFORDERN"}
              </button>
              <button onClick={onZurueck} className="w-full text-xs text-center mt-4 text-gray-500 underline">
                Zurück zur Anmeldung
              </button>
            </>
          )}
        </TiltCard>
      </div>
    </div>
  );
}

/* ---------- Neues Passwort nach Klick auf den Rücksetz-Link ---------- */

function PasswortNeuVergeben({ onFertig }) {
  const [neu, setNeu] = useState("");
  const [wiederholung, setWiederholung] = useState("");
  const [zeigen, setZeigen] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [ladend, setLadend] = useState(false);

  async function speichern() {
    setFehler(null);
    if (neu.length < 8) return setFehler("Das neue Passwort muss mindestens 8 Zeichen haben.");
    if (neu !== wiederholung) return setFehler("Die beiden Passwörter stimmen nicht überein.");
    setLadend(true);
    const { error } = await supabase.auth.updateUser({ password: neu });
    if (error) {
      setLadend(false);
      setFehler(error.message);
      return;
    }
    // Der Spieler hat sich selbst ein Passwort gesetzt — die erzwungene Änderung entfällt.
    const { data: { user } } = await supabase.auth.getUser();
    if (user) await supabase.from("profiles").update({ muss_passwort_aendern: false }).eq("id", user.id);
    setLadend(false);
    onFertig();
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6"
      style={{ background: `radial-gradient(circle at 30% 20%, ${COLORS.petrol}, ${COLORS.petrolDark})`, fontFamily: "Inter, sans-serif" }}
    >
      <div className="w-full max-w-sm">
        <TiltCard tone="paper" className="p-8 shadow-2xl">
          <h1 className="text-lg font-bold text-center mb-4" style={{ color: COLORS.petrolDark, fontFamily: "Oswald, sans-serif" }}>
            NEUES PASSWORT
          </h1>
          <p className="text-sm text-gray-600 mb-4">Vergib jetzt dein neues Passwort — mindestens 8 Zeichen.</p>

          <label className="block text-xs font-medium mb-1" style={{ color: COLORS.anthracite }}>Neues Passwort</label>
          <div className="relative mb-3">
            <input
              type={zeigen ? "text" : "password"}
              value={neu}
              onChange={(e) => setNeu(e.target.value)}
              className="w-full border rounded-md px-3 py-2 pr-9 text-sm"
            />
            <button type="button" onClick={() => setZeigen(!zeigen)} className="absolute right-2 top-2.5 text-gray-400">
              {zeigen ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          <label className="block text-xs font-medium mb-1" style={{ color: COLORS.anthracite }}>Wiederholen</label>
          <input
            type={zeigen ? "text" : "password"}
            value={wiederholung}
            onChange={(e) => setWiederholung(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && speichern()}
            className="w-full border rounded-md px-3 py-2 mb-3 text-sm"
          />

          {fehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
          <button
            onClick={speichern}
            disabled={ladend}
            className="w-full py-2.5 rounded-md text-white font-semibold text-sm"
            style={{ background: COLORS.orange, fontFamily: "Oswald, sans-serif", opacity: ladend ? 0.6 : 1 }}
          >
            {ladend ? "SPEICHERE…" : "PASSWORT SPEICHERN"}
          </button>
        </TiltCard>
      </div>
    </div>
  );
}

function Login({ onLogin }) {
  const [email, setEmail] = useState("");
  const [passwort, setPasswort] = useState("");
  const [zeigen, setZeigen] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [ladend, setLadend] = useState(false);
  const [vergessenOffen, setVergessenOffen] = useState(false);

  if (vergessenOffen) return <PasswortVergessen onZurueck={() => setVergessenOffen(false)} />;

  async function anmelden() {
    setFehler(null);
    setLadend(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password: passwort });
    if (error) {
      setFehler(error.message === "Invalid login credentials" ? "E-Mail oder Passwort ist falsch." : error.message);
      setLadend(false);
      return;
    }
    const { data: profil, error: profilError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", data.user.id)
      .single();

    setLadend(false);
    if (profilError || !profil) {
      setFehler("Anmeldung erfolgreich, aber kein Spielerprofil gefunden. Bitte beim Admin melden.");
      return;
    }
    onLogin(profil);
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6"
      style={{ background: `radial-gradient(circle at 30% 20%, ${COLORS.petrol}, ${COLORS.petrolDark})`, fontFamily: "Inter, sans-serif" }}
    >
      <div className="w-full max-w-sm">
        <TiltCard tone="paper" className="p-8 shadow-2xl">
          <div className="flex flex-col items-center mb-6">
            <img src={logoKlein} alt="TTV 97 Kamenz e.V." className="w-20 h-20 rounded-2xl mb-3" />
            <h1 className="text-xl font-bold text-center" style={{ color: COLORS.petrolDark, fontFamily: "Oswald, sans-serif" }}>
              TTV 97 KAMENZ e.V.
            </h1>
          </div>
          <label className="block text-xs font-medium mb-1" style={{ color: COLORS.anthracite }}>E-Mail</label>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full border rounded-md px-3 py-2 mb-4 text-sm"
            placeholder="deine@adresse.de"
          />
          <label className="block text-xs font-medium mb-1" style={{ color: COLORS.anthracite }}>Passwort</label>
          <div className="relative mb-2">
            <input
              type={zeigen ? "text" : "password"}
              value={passwort}
              onChange={(e) => setPasswort(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && anmelden()}
              className="w-full border rounded-md px-3 py-2 pr-9 text-sm"
              placeholder="••••••••"
            />
            <button type="button" onClick={() => setZeigen(!zeigen)} className="absolute right-2 top-2.5 text-gray-400">
              {zeigen ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {fehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
          <button
            onClick={anmelden}
            disabled={ladend}
            className="w-full py-2.5 rounded-md text-white font-semibold text-sm transition mt-2"
            style={{ background: COLORS.orange, fontFamily: "Oswald, sans-serif", opacity: ladend ? 0.6 : 1 }}
          >
            {ladend ? "MELDE AN…" : "ANMELDEN"}
          </button>
          <button
            onClick={() => setVergessenOffen(true)}
            className="w-full text-xs text-center mt-3 underline"
            style={{ color: COLORS.petrol }}
          >
            Passwort vergessen?
          </button>
          <p className="text-[11px] text-center mt-4 text-gray-500">
            Erstanmeldung? Nutze das Einmalpasswort vom Admin – du wirst danach direkt zur Passwortänderung geführt.
          </p>
        </TiltCard>
      </div>
    </div>
  );
}

/* ---------- Erstes Login: Passwort muss geändert werden ---------- */

function ErstesPasswortAendern({ profil, onFertig }) {
  const [neu, setNeu] = useState("");
  const [wiederholung, setWiederholung] = useState("");
  const [fehler, setFehler] = useState(null);
  const [ladend, setLadend] = useState(false);

  async function speichern() {
    setFehler(null);
    if (neu.length < 8) return setFehler("Das neue Passwort muss mindestens 8 Zeichen haben.");
    if (neu !== wiederholung) return setFehler("Die beiden Passwörter stimmen nicht überein.");

    setLadend(true);
    const { error: updateError } = await supabase.auth.updateUser({ password: neu });
    if (updateError) {
      setFehler(updateError.message);
      setLadend(false);
      return;
    }
    const { error: profilError } = await supabase
      .from("profiles")
      .update({ muss_passwort_aendern: false })
      .eq("id", profil.id);
    setLadend(false);
    if (profilError) return setFehler(profilError.message);
    onFertig();
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ background: COLORS.petrolDark }}>
      <TiltCard tone="paper" className="p-8 shadow-2xl w-full max-w-sm">
        <div className="flex items-center gap-2 mb-4">
          <KeyRound size={18} style={{ color: COLORS.orange }} />
          <h2 className="font-bold" style={{ color: COLORS.petrolDark, fontFamily: "Oswald, sans-serif" }}>Passwort festlegen</h2>
        </div>
        <p className="text-sm text-gray-500 mb-4">
          Willkommen, {profil.vorname}! Bevor es losgeht, lege bitte ein eigenes Passwort fest — das Einmalpasswort vom Admin ist danach ungültig.
        </p>
        <label className="block text-xs font-medium mb-1">Neues Passwort</label>
        <input type="password" value={neu} onChange={(e) => setNeu(e.target.value)} className="w-full border rounded-md px-3 py-2 mb-3 text-sm" />
        <label className="block text-xs font-medium mb-1">Wiederholen</label>
        <input type="password" value={wiederholung} onChange={(e) => setWiederholung(e.target.value)} className="w-full border rounded-md px-3 py-2 mb-4 text-sm" />
        {fehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
        <button
          onClick={speichern}
          disabled={ladend}
          className="w-full py-2.5 rounded-md text-white font-semibold text-sm"
          style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}
        >
          {ladend ? "Speichere…" : "Passwort speichern und starten"}
        </button>
      </TiltCard>
    </div>
  );
}

/* ---------- Einführungs-Tour (nur beim allerersten Start) ---------- */

function baueOnboardingSchritte(profil) {
  const admin = profil.ist_admin;
  const leiter = istTeamLeiter(profil);
  const verwaltet = admin || leiter; // darf Inhalte pflegen (mind. der eigenen Mannschaft)

  const schritte = [
    {
      icon: Sparkles,
      titel: profil.vorname ? `Willkommen, ${profil.vorname}!` : "Willkommen beim TTV 97 Kamenz",
      text:
        "Schön, dass du beim TTV 97 Kamenz dabei bist. Diese App bringt alles zusammen, was bei uns über die Saison hinweg organisiert werden muss — für alle Mannschaften des Vereins an einem Ort. " +
        "Wer kann am Freitag, wer ist verhindert, wo fehlt noch ein Spieler? Statt langer Telefonketten und untergegangener Chatnachrichten sagst du hier einmal Bescheid, und alle sehen es sofort. " +
        "Dazu kommen die wichtigen Vereinstermine im Jahr und unsere internen Turniere, die sich damit von der Anmeldung bis zum letzten Satz planen lassen. " +
        "Je mehr von uns mitmachen, desto besser funktioniert es — und desto entspannter wird der Spieltag für alle. Zwei Minuten, dann kennst du dich aus.",
    },
    {
      icon: LayoutDashboard,
      titel: "Dein Dashboard",
      text: "Hier siehst du auf einen Blick euren Tabellenplatz, das nächste Spiel, offene Umfragen, ungelesene Nachrichten und anstehende Termine.",
    },
    {
      icon: Table2,
      titel: "Tabelle & Ergebnisse",
      text: verwaltet
        ? "Die aktuelle Tabelle und alle Spielergebnisse eurer Liga — automatisch vom Verband geholt. Beim Öffnen aktualisiert sich beides von selbst; über \"Jetzt aktualisieren\" holst du dir zusätzlich jederzeit sofort den neuesten Stand. Über die Reiter oben kannst du auch andere Mannschaften des Vereins ansehen."
        : "Die aktuelle Tabelle und alle Spielergebnisse eurer Liga — automatisch vom Verband geholt und beim Öffnen von selbst aktualisiert. Über die Reiter oben kannst du auch die Tabellen der anderen Mannschaften des Vereins ansehen.",
    },
    {
      icon: ShieldCheck,
      titel: "Spielerplanung",
      text: "Sag für jedes Spiel Bescheid, ob du Zeit hast: einfach auf dein Feld tippen, um zwischen offen/zugesagt/abgesagt zu wechseln. Unten siehst du je Spieltag die Zahl der Zusagen — orange bedeutet, dass noch Spieler fehlen. Violett markierte Spalten heißen: Eine Nachbar-Mannschaft spielt am selben Tag, von dort kann also niemand aushelfen.",
    },
    {
      icon: Clock,
      titel: "Schichtplan & Kontaktdaten",
      text: "Wenn du im Schichtsystem arbeitest, kannst du deine Rotation in den Einstellungen hinterlegen (z. B. Woche 1 Früh, Woche 2 Spät, Woche 3 Nacht). In der Spielerplanung sieht deine Mannschaft dann bei jedem Spieltag, welche Schicht du hast — das erspart viel Nachfragen. Ob Schichtplan und Telefonnummer für andere sichtbar sind, entscheidest du selbst.",
    },
    {
      icon: CalendarDays,
      titel: "Kalender",
      text: verwaltet
        ? "Trainings, Spiele und weitere Termine – bei Bedarf direkt in deinen eigenen Kalender exportierbar. Als " + (admin ? "Admin" : "Mannschaftsführer") + " kannst du hier außerdem selbst neue Termine anlegen."
        : "Trainings, Spiele und weitere Termine – bei Bedarf auch direkt in deinen eigenen Kalender (Google/Apple) exportierbar.",
    },
    {
      icon: Users,
      titel: "Kader",
      text: "Die Mannschaftsaufstellung sowie Kontaktdaten der Mitspieler, sofern sie diese sichtbar gemacht haben. Deine eigene Sichtbarkeit stellst du in den Einstellungen ein.",
    },
    {
      icon: Vote,
      titel: "Umfragen & Nachrichten",
      text: verwaltet
        ? "Bei Umfragen einfach abstimmen — oder als " + (admin ? "Admin" : "Mannschaftsführer") + " selbst welche erstellen. Fehlen einer Mannschaft Spieler, fragt die App automatisch bei der darunter liegenden Mannschaft nach; meldet sich dort bis zum Ende der Anfrage-Frist niemand, schlägt sie von allein freie Ausweichtermine für eine Spielverlegung zur Abstimmung vor. Im Nachrichten-Postfach schreibst du direkt mit anderen Spielern, nach Mannschaften sortiert."
        : "Bei Umfragen einfach abstimmen — manchmal fragt eine andere Mannschaft nach Aushilfe, manchmal geht es um einen Ausweichtermin für ein Spiel. Im Nachrichten-Postfach schreibst du direkt mit anderen Spielern, nach Mannschaften sortiert.",
    },
    {
      icon: Bell,
      titel: "Benachrichtigungen",
      text: "Über die Glocke oben rechts siehst du auf einen Blick, was neu für dich ist: ungelesene Nachrichten, Umfragen, bei denen deine Stimme noch fehlt, und die nächsten Termine. Zusätzlich schickt dir die App eine E-Mail bei neuen Umfragen, Nachrichten und Terminen — in den Einstellungen legst du selbst fest, worüber du informiert werden möchtest.",
    },
    {
      icon: Trophy,
      titel: "Vereinsturniere",
      text: verwaltet
        ? "Interne Turniere im Einzel (Schweizer System oder Jeder-gegen-jeden) oder Doppel. Zu jedem Turnier entsteht automatisch eine Anmelde-Umfrage und auf Wunsch ein Kalendertermin. Ergebnisse werden satzweise eingetragen, die Tabelle rechnet live mit."
        : "Interne Turniere im Einzel oder Doppel: Über die Anmelde-Umfrage sagst du zu, während des Turniers siehst du Spielplan, deine Partien und die Live-Tabelle.",
    },
  ];

  if (leiter && !admin) {
    schritte.push({
      icon: Shield,
      titel: "Deine Mannschaftsführer-Rechte",
      text: "Als Mannschaftsführer bzw. Stellvertreter hast du zwei zusätzliche Reiter: \"Mannschaften\" (Saison-Links wie Tabelle/Spielplan für eure Mannschaft pflegen) und \"Spieler\" (Spieler eurer Mannschaft anlegen, bearbeiten, Passwort zurücksetzen). Das gilt jeweils nur für deine eigene Mannschaft. Außerdem kannst du Umfragen und Turniere erstellen und im Dashboard bei Spielermangel eine Aushilfe-Anfrage an die darunter liegende Mannschaft starten.",
    });
  }

  if (admin) {
    schritte.push({
      icon: Shield,
      titel: "Deine Admin-Rechte",
      text: "Als Admin hast du vollen Zugriff auf alle Mannschaften: Teams anlegen, Spieler verwalten, Admin-Rechte vergeben, Saison-Links pflegen sowie Umfragen, Turniere und Termine für alle oder einzelne Mannschaften erstellen — über die Reiter \"Mannschaften\" und \"Spieler\". In den Einstellungen kannst du außerdem Neuigkeiten verfassen, die allen Spielern beim nächsten Öffnen der App angezeigt werden.",
    });
  }

  return schritte;
}

function OnboardingTour({ profil, onFertig }) {
  const [schritt, setSchritt] = useState(0);
  const [ladend, setLadend] = useState(false);
  const schritte = baueOnboardingSchritte(profil);
  const istLetzterSchritt = schritt === schritte.length - 1;

  async function abschliessen() {
    setLadend(true);
    await supabase.from("profiles").update({ onboarding_gesehen: true }).eq("id", profil.id);
    setLadend(false);
    onFertig();
  }

  const aktuell = schritte[schritt];
  const Icon = aktuell.icon;

  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ background: COLORS.petrolDark }}>
      <TiltCard tone="paper" className="p-8 shadow-2xl w-full max-w-sm relative">
        <button
          onClick={abschliessen}
          disabled={ladend}
          className="absolute top-4 right-4 text-xs text-gray-400 hover:text-gray-600"
        >
          Beenden
        </button>

        <div className="w-12 h-12 rounded-full flex items-center justify-center mb-4" style={{ background: COLORS.orange }}>
          <Icon size={22} color="white" />
        </div>

        <h2 className="font-bold text-lg mb-2" style={{ color: COLORS.petrolDark, fontFamily: "Oswald, sans-serif" }}>
          {aktuell.titel}
        </h2>
        <p className="text-sm text-gray-500 mb-6 leading-relaxed max-h-[45vh] overflow-y-auto">{aktuell.text}</p>

        <div className="flex items-center justify-center gap-1.5 mb-6">
          {schritte.map((_, i) => (
            <div
              key={i}
              className="h-1.5 rounded-full transition-all"
              style={{ width: i === schritt ? 20 : 6, background: i === schritt ? COLORS.orange : "#E0DED8" }}
            />
          ))}
        </div>

        <div className="flex gap-2">
          {schritt > 0 && (
            <button onClick={() => setSchritt((s) => s - 1)} className="flex-1 py-2.5 rounded-md text-sm font-semibold border">
              Zurück
            </button>
          )}
          <button
            onClick={istLetzterSchritt ? abschliessen : () => setSchritt((s) => s + 1)}
            disabled={ladend}
            className="flex-1 py-2.5 rounded-md text-white text-sm font-semibold"
            style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}
          >
            {ladend ? "…" : istLetzterSchritt ? "Los geht's!" : "Weiter"}
          </button>
        </div>
      </TiltCard>
    </div>
  );
}

function PasswortAendern({ profil }) {
  const [alt, setAlt] = useState("");
  const [neu, setNeu] = useState("");
  const [wiederholung, setWiederholung] = useState("");
  const [status, setStatus] = useState(null);
  const [ladend, setLadend] = useState(false);

  async function speichern() {
    setStatus(null);
    if (neu.length < 8) return setStatus({ art: "fehler", text: "Das neue Passwort muss mindestens 8 Zeichen haben." });
    if (neu !== wiederholung) return setStatus({ art: "fehler", text: "Die beiden neuen Passwörter stimmen nicht überein." });

    setLadend(true);
    const { error: pruefFehler } = await supabase.auth.signInWithPassword({ email: profil.email, password: alt });
    if (pruefFehler) {
      setLadend(false);
      return setStatus({ art: "fehler", text: "Das aktuelle Passwort ist nicht korrekt." });
    }
    const { error: updateFehler } = await supabase.auth.updateUser({ password: neu });
    setLadend(false);
    if (updateFehler) return setStatus({ art: "fehler", text: updateFehler.message });
    setAlt(""); setNeu(""); setWiederholung("");
    setStatus({ art: "erfolg", text: "Passwort wurde geändert." });
  }

  return (
    <div className="bg-white rounded-lg border p-5 max-w-md">
      <SectionLabel icon={KeyRound}>Passwort ändern</SectionLabel>
      <label className="block text-xs text-gray-500 mb-1">Aktuelles Passwort</label>
      <input type="password" value={alt} onChange={(e) => setAlt(e.target.value)} className="w-full border rounded-md px-3 py-2 mb-3 text-sm" />
      <label className="block text-xs text-gray-500 mb-1">Neues Passwort</label>
      <input type="password" value={neu} onChange={(e) => setNeu(e.target.value)} className="w-full border rounded-md px-3 py-2 mb-3 text-sm" />
      <label className="block text-xs text-gray-500 mb-1">Neues Passwort wiederholen</label>
      <input type="password" value={wiederholung} onChange={(e) => setWiederholung(e.target.value)} className="w-full border rounded-md px-3 py-2 mb-3 text-sm" />
      {status && (
        <p className="text-xs mb-3" style={{ color: status.art === "fehler" ? COLORS.orangeDeep : COLORS.petrol }}>{status.text}</p>
      )}
      <button
        onClick={speichern}
        disabled={ladend}
        className="px-4 py-2 rounded-md text-white text-sm font-semibold"
        style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}
      >
        {ladend ? "Speichere…" : "Passwort speichern"}
      </button>
    </div>
  );
}

/* ---------- Dashboard ---------- */

function Dashboard({ saison, profil, onOeffneUmfrage, onOeffneNachricht, onOeffneKalender, onOeffneBericht, onOeffneVerlegung }) {
  const [ladend, setLadend] = useState(true);
  const [eigenerTabellenplatz, setEigenerTabellenplatz] = useState(null);
  const [naechstesSpiel, setNaechstesSpiel] = useState(null);
  const [geburtstag, setGeburtstag] = useState(null);
  const [termine, setTermine] = useState([]);
  const [offeneUmfragen, setOffeneUmfragen] = useState([]);
  const [ungeleseneNachrichten, setUngeleseneNachrichten] = useState([]);

  useEffect(() => {
    if (!saison) return;
    setLadend(true);
    (async () => {
      const [{ data: tabelleZeile }, { data: spiele }, { data: profile }, { data: kalender }, { data: umfragen }, { data: eigeneAntworten }, { data: nachrichten }] = await Promise.all([
        supabase.from("tabelle").select("*").eq("saison_id", saison.id).eq("ist_eigenes_team", true).maybeSingle(),
        supabase.from("verbands_spiele").select("*").eq("saison_id", saison.id),
        supabase.from("profiles").select("id, vorname, nachname, geburtstag"),
        supabase.from("kalender_ereignisse").select("*").gte("datum", new Date().toISOString()).order("datum").limit(4),
        supabase.from("umfragen").select("id, titel, anonym").eq("aktiv", true),
        supabase.from("umfrage_antworten").select("umfrage_id").eq("spieler_id", profil.id),
        supabase.from("nachrichten").select("id, von_id").eq("an_id", profil.id).eq("gelesen", false),
      ]);
      setEigenerTabellenplatz(tabelleZeile ?? null);
      setNaechstesSpiel(naechstesAnstehendesSpiel(spiele));
      setGeburtstag(naechsterGeburtstag(profile ?? []));
      setTermine(kalender ?? []);
      const beantwortetIds = new Set((eigeneAntworten ?? []).map((a) => a.umfrage_id));
      setOffeneUmfragen((umfragen ?? []).filter((u) => !beantwortetIds.has(u.id)));
      setUngeleseneNachrichten(nachrichten ?? []);
      setLadend(false);
    })();
  }, [saison, profil.id]);

  if (ladend) return <Leerzustand text="Lade Dashboard…" />;

  const ungeleseneAbsenderAnzahl = new Set(ungeleseneNachrichten.map((n) => n.von_id)).size;

  return (
    <div className="space-y-6">
      {hatHeuteGeburtstag(profil) && (
        <div
          className="rounded-lg p-4 text-white"
          style={{ background: `linear-gradient(135deg, #F0895C, ${COLORS.orange} 60%, ${COLORS.orangeDeep})` }}
        >
          <p className="font-bold text-lg" style={{ fontFamily: "Oswald, sans-serif" }}>
            🎉 Alles Gute zum Geburtstag, {profil.vorname}!
          </p>
          <p className="text-sm opacity-90 mt-1">
            Der ganze TTV 97 Kamenz gratuliert dir — feier schön und bleib gesund.
          </p>
        </div>
      )}

      <VerlegungsRueckfragen profil={profil} onPruefen={(spiel, mannschaftId) => onOeffneVerlegung?.(mannschaftId, spiel.id)} />

      <NeueSpielberichte profil={profil} onOeffnen={onOeffneBericht} />

      <News profil={profil} />

      <div className="grid md:grid-cols-3 gap-4">
        <TiltCard tone="petrol" className="p-5 text-white">
          <SectionLabel icon={Trophy}>Aktuelle Tabelle</SectionLabel>
          {eigenerTabellenplatz ? (
            <>
              <p className="text-3xl font-bold" style={{ fontFamily: "Oswald, sans-serif" }}>Platz {eigenerTabellenplatz.platz}</p>
              {/* "spiele" ist die Summe der Einzelspiele — gemeint sind hier die
                  ausgetragenen Begegnungen, also die Spalte ST. */}
              <p className="text-sm opacity-80 mt-1">
                {eigenerTabellenplatz.punkte_plus != null
                  ? `${eigenerTabellenplatz.punkte_plus}:${eigenerTabellenplatz.punkte_minus} Punkte`
                  : `${eigenerTabellenplatz.punkte} ${eigenerTabellenplatz.punkte === 1 ? "Punkt" : "Punkte"}`}
                {eigenerTabellenplatz.st != null &&
                  ` aus ${eigenerTabellenplatz.st} ${eigenerTabellenplatz.st === 1 ? "Spiel" : "Spielen"}`}
              </p>
            </>
          ) : (
            <p className="text-sm opacity-80">Noch keine Tabelle hinterlegt — im Reiter "Tabelle" aktualisieren.</p>
          )}
        </TiltCard>

        <TiltCard tone="orange" className="p-5 text-white">
          <SectionLabel icon={CalendarDays}>Nächstes Spiel</SectionLabel>
          {naechstesSpiel ? (
            <>
              <p className="text-lg font-bold" style={{ fontFamily: "Oswald, sans-serif" }}>
                {naechstesSpiel.ist_heimspiel ? naechstesSpiel.gastteam : naechstesSpiel.heimteam}
              </p>
              <p className="text-sm opacity-90 mt-1">
                {wochentagLang(effektivesSpielDatum(naechstesSpiel))}, {formatDatum(effektivesSpielDatum(naechstesSpiel))}
                {uhrzeit(effektivesSpielDatum(naechstesSpiel)) && ` · ${uhrzeit(effektivesSpielDatum(naechstesSpiel))}`}
                {" · "}{naechstesSpiel.ist_heimspiel ? "Heimspiel" : "Auswärts"}
                {naechstesSpiel.verlegt && <span className="ml-1 opacity-80">· verlegt</span>}
              </p>
            </>
          ) : (
            <p className="text-sm opacity-90">Noch kein Spiel terminiert.</p>
          )}
        </TiltCard>

        <TiltCard tone="paper" className="p-5 border">
          <SectionLabel icon={Cake}>Nächster Geburtstag</SectionLabel>
          {geburtstag ? (
            <>
              <p className="text-lg font-bold" style={{ color: COLORS.petrolDark, fontFamily: "Oswald, sans-serif" }}>
                {geburtstag.vorname} {geburtstag.nachname}
              </p>
              <p className="text-sm text-gray-500 mt-1">
                {geburtstag.istHeute ? "🎉 heute!" : formatDatum(geburtstag.next.toISOString())}
                {geburtstag.wirdAlt != null && <span> · wird {geburtstag.wirdAlt}</span>}
              </p>
              <button
                onClick={() => geburtstagHerunterladen(geburtstag)}
                className="text-xs mt-2 inline-flex items-center gap-1 font-medium underline"
                style={{ color: COLORS.petrol }}
              >
                <Cake size={12} /> In meinen Kalender
              </button>
            </>
          ) : (
            <p className="text-sm text-gray-400">Keine Geburtstage hinterlegt.</p>
          )}
        </TiltCard>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        <div className="bg-white rounded-lg border p-5">
          <SectionLabel icon={Vote}>
            Offene Umfragen {offeneUmfragen.length > 0 && <span className="ml-1 text-white text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: COLORS.orange }}>{offeneUmfragen.length} neu</span>}
          </SectionLabel>
          {offeneUmfragen.length === 0 ? (
            <p className="text-sm text-gray-400">Keine offenen Umfragen.</p>
          ) : (
            <ul className="space-y-2">
              {offeneUmfragen.map((u) => (
                <li key={u.id}>
                  <button
                    onClick={() => onOeffneUmfrage(u.id)}
                    className="flex items-center gap-2 text-sm text-gray-700 hover:text-gray-900 w-full text-left"
                  >
                    <Vote size={14} style={{ color: COLORS.orange }} />
                    <span className="underline decoration-gray-300">{u.titel}</span>
                    {u.anonym && <HelpCircle size={12} className="text-gray-400 shrink-0" title="Anonyme Umfrage" />}
                    <ChevronRight size={14} className="text-gray-300 ml-auto" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white rounded-lg border p-5">
          <SectionLabel icon={MessageSquare}>
            Nachrichten {ungeleseneNachrichten.length > 0 && <span className="ml-1 text-white text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: COLORS.orange }}>{ungeleseneNachrichten.length} neu</span>}
          </SectionLabel>
          {ungeleseneNachrichten.length === 0 ? (
            <p className="text-sm text-gray-400">Keine neuen Nachrichten.</p>
          ) : (
            <button onClick={() => onOeffneNachricht(null)} className="flex items-center gap-2 text-sm text-gray-700 hover:text-gray-900 w-full text-left">
              <MessageSquare size={14} style={{ color: COLORS.orange }} />
              <span className="underline decoration-gray-300">
                {ungeleseneAbsenderAnzahl === 1 ? "Neue Nachricht ansehen" : `Neue Nachrichten von ${ungeleseneAbsenderAnzahl} Spielern`}
              </span>
              <ChevronRight size={14} className="text-gray-300 ml-auto" />
            </button>
          )}
        </div>

        <div className="bg-white rounded-lg border p-5">
          <SectionLabel icon={CalendarDays}>Anstehende Termine</SectionLabel>
          {termine.length === 0 ? (
            <Leerzustand text="Keine anstehenden Termine." />
          ) : (
            <ul className="space-y-2">
              {termine.map((e) => (
                <li key={e.id}>
                  <button
                    onClick={onOeffneKalender}
                    className="w-full flex items-center justify-between text-sm text-left hover:opacity-70"
                  >
                    <span className="text-gray-700 flex items-center gap-1.5 min-w-0">
                      <span className="truncate">{e.titel}</span>
                      {e.anhang_url && <FileText size={12} className="shrink-0 text-gray-400" />}
                    </span>
                    <span className="text-xs text-gray-400 shrink-0 ml-2 flex items-center gap-1">
                      {formatDatum(e.datum)}
                      <ChevronRight size={12} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <MannschaftsUebersicht profil={profil} />
    </div>
  );
}

/* ---------- Automatische Eskalation: Aushilfe-Umfrage → Verlegungs-Umfrage ----------

   Ablauf:
   1. Eine Mannschaft bittet die darunter liegende Mannschaft per Umfrage um Aushilfe.
   2. Meldet sich bis zum Ende der Laufzeit niemand mit "Ja" (Vorgabe 5 Tage, beim
      Anlegen frei einstellbar — oder haben vorher schon alle
      Angefragten abgesagt), wird die Umfrage automatisch beendet.
   3. Sofort danach entsteht eine neue Umfrage für die eigene Mannschaft mit konkreten
      Ausweichterminen, auf die das Spiel verlegt werden könnte (Mehrfachauswahl).

   Die Terminvorschläge berechnet die App selbst: gleicher Wochentag wie der reguläre
   Spieltag, und nur Tage, an denen keine Vereinsmannschaft ein Spiel und die eigene
   Mannschaft keinen Kalendertermin hat.

   Geprüft wird beim Start der App durch Admins und Mannschaftsführer — nur sie haben
   die nötigen Schreibrechte. */

// Laufzeit einer Aushilfe-Anfrage: 5 Tage als Vorgabe, beim Start jedes Mal
// abgefragt und frei einstellbar.
const AUSHILFE_FRIST_TAGE_STANDARD = 5;
const AUSHILFE_FRIST_TAGE_MIN = 1;
const AUSHILFE_FRIST_TAGE_MAX = 21;
const VERLEGUNG_MAX_VORSCHLAEGE = 5;

// Mögliche Laufzeit für eine Anfrage: nie über den Spieltag hinaus, danach
// nützt eine Zusage nichts mehr.
function aushilfeMaxTage(spielDatum) {
  const tageBisSpiel = spielDatum
    ? Math.floor((new Date(spielDatum).getTime() - Date.now()) / 86400000)
    : AUSHILFE_FRIST_TAGE_MAX;
  return Math.max(AUSHILFE_FRIST_TAGE_MIN, Math.min(AUSHILFE_FRIST_TAGE_MAX, tageBisSpiel));
}

/* Dialog vor dem Absenden einer Aushilfe-Anfrage.
   Hier wird gewählt, welche der tiefer eingestuften Mannschaften gefragt werden
   und wie lange die Umfrage laufen soll. Je angekreuzter Mannschaft entsteht
   eine eigene Umfrage — so bleibt die Sichtbarkeit je Mannschaft sauber getrennt. */
  // Eine einzige graue Zeile unter dem Status: wer es eingetragen hat und wann.
  // Bewusst knapp gehalten — in der Tabellenansicht stehen bis zu sieben
  // Spalten nebeneinander, jede zusätzliche Zeile kostet dort spürbar Platz.
  function meldungMeta(iso, herkunft) {
    const teile = [];
    if (herkunft?.vorname) teile.push(`von ${herkunft.vorname}`);

    const d = iso ? new Date(iso) : null;
    if (d && !Number.isNaN(d.getTime())) {
      const heute = new Date();
      const gleicherTag =
        d.getDate() === heute.getDate() &&
        d.getMonth() === heute.getMonth() &&
        d.getFullYear() === heute.getFullYear();
      const uhr = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      teile.push(gleicherTag ? `heute ${uhr}` : `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} ${uhr}`);
    }

    return teile.length > 0 ? teile.join(" · ") : null;
  }

function AushilfeAnfrageDialog({ info, onAbbrechen, onSenden }) {
  const [gewaehlt, setGewaehlt] = useState(() => info.mannschaften.slice(0, 1).map((m) => m.id));
  const [tage, setTage] = useState(String(Math.min(AUSHILFE_FRIST_TAGE_STANDARD, info.maxTage)));
  const [sendet, setSendet] = useState(false);

  const tageZahl = Math.round(Number(String(tage).trim().replace(",", ".")));
  const tageGueltig = Number.isFinite(tageZahl) && tageZahl >= AUSHILFE_FRIST_TAGE_MIN && tageZahl <= info.maxTage;
  const bereit = gewaehlt.length > 0 && tageGueltig && !sendet;

  function umschalten(id) {
    setGewaehlt((alt) => (alt.includes(id) ? alt.filter((x) => x !== id) : [...alt, id]));
  }

  const endet = tageGueltig ? new Date(Date.now() + tageZahl * 24 * 60 * 60 * 1000) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div className="bg-white rounded-lg max-w-md w-full p-6 max-h-[85vh] overflow-y-auto">
        <h3 className="font-bold mb-1" style={{ color: COLORS.anthracite, fontFamily: "Oswald, sans-serif" }}>
          Aushilfe anfragen
        </h3>
        <p className="text-sm text-gray-600 mb-4">
          {info.gegner} am {info.datumText}{info.zeit ? ` um ${info.zeit}` : ""} — es {info.fehlend === 1 ? "fehlt 1 Spieler" : `fehlen ${info.fehlend} Spieler`}.
        </p>

        <p className="text-sm font-semibold mb-2" style={{ color: COLORS.anthracite }}>Wen fragen?</p>
        <div className="space-y-2 mb-4">
          {info.mannschaften.map((m) => (
            <label key={m.id} className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={gewaehlt.includes(m.id)}
                onChange={() => umschalten(m.id)}
                style={{ accentColor: COLORS.orange }}
              />
              <span>{m.name}</span>
            </label>
          ))}
        </div>
        {gewaehlt.length === 0 && (
          <p className="text-xs mb-4" style={{ color: COLORS.orangeDeep }}>Bitte mindestens eine Mannschaft auswählen.</p>
        )}
        {gewaehlt.length > 1 && (
          <p className="text-xs text-gray-500 mb-4">
            Jede angekreuzte Mannschaft bekommt eine eigene Umfrage. Melden sich mehrere, entscheidest du beim Einplanen.
          </p>
        )}

        <p className="text-sm font-semibold mb-2" style={{ color: COLORS.anthracite }}>Wie lange soll die Anfrage laufen?</p>
        <div className="flex items-center gap-2 mb-1">
          <input
            type="number"
            min={AUSHILFE_FRIST_TAGE_MIN}
            max={info.maxTage}
            value={tage}
            onChange={(e) => setTage(e.target.value)}
            className="w-20 px-3 py-2 border rounded-md text-sm"
            style={{ WebkitAppearance: "none" }}
          />
          <span className="text-sm text-gray-600">Tage</span>
        </div>
        <p className="text-xs text-gray-500 mb-5">
          {tageGueltig && endet
            ? `Endet am ${formatDatum(endet.toISOString())}.`
            : `Bitte eine Zahl zwischen ${AUSHILFE_FRIST_TAGE_MIN} und ${info.maxTage} eintragen.`}
          {info.maxTage < AUSHILFE_FRIST_TAGE_STANDARD ? " Länger geht nicht — danach ist Spieltag." : ""}
        </p>

        <div className="flex gap-2 justify-end">
          <button onClick={onAbbrechen} disabled={sendet} className="px-4 py-2 rounded-md text-sm border">
            Abbrechen
          </button>
          <button
            onClick={() => { setSendet(true); onSenden({ mannschaftIds: gewaehlt, tage: tageZahl }); }}
            disabled={!bereit}
            className="px-4 py-2 rounded-md text-white text-sm font-semibold"
            style={{ background: COLORS.orange, opacity: bereit ? 1 : 0.5 }}
          >
            {sendet ? "sende…" : "Anfrage senden"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Zeitpunkt für <input type="datetime-local"> in lokaler Zeit ("2026-10-09T19:30").
// toISOString() liefert UTC und würde die Uhrzeit um 1 bis 2 Stunden verschieben.
function lokalFuerEingabe(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------- Verlegung: gemeinsamer Kern ----------
   Wird von der Spielerplanung ("verlegen") und von "Diesen Termin ansetzen" in der
   Umfrage benutzt, damit beide gleich arbeiten: Änderung prüfen, Rückmeldungen
   sichern und zurücksetzen, Mannschaft informieren — und alles wieder herstellen können. */

const MELDUNG_SPALTEN = "saison_id, spiel_id, spieler_id, status, aktualisiert_am, gesetzt_von";

// Alles, was eine Verlegung am Spiel verändern kann — damit sie sich vollständig zurücknehmen lässt
function spielZustandFuerSicherung(spiel) {
  const z = { ist_heimspiel: spiel.ist_heimspiel, heimteam: spiel.heimteam, gastteam: spiel.gastteam };
  if ("heim_getauscht" in spiel) z.heim_getauscht = spiel.heim_getauscht ?? false;
  if ("spielort_adresse" in spiel) {
    z.spielort_name = spiel.spielort_name ?? null;
    z.spielort_adresse = spiel.spielort_adresse ?? null;
    z.spielort_hinweis = spiel.spielort_hinweis ?? null;
  }
  return z;
}

// neuerTermin: Date oder null ("nur als verlegt markieren"). Gibt { fehler, hinweise, tauschen } zurück.
async function spielVerlegenAusfuehren({ spiel, neuerTermin, grund, tauschen, mannschaftId, profil }) {
  const hinweise = [];
  const neuerIso = neuerTermin ? neuerTermin.toISOString() : null;
  const tauschenJetzt = Boolean(tauschen) && !spiel.ergebnis;

  // 1. Stand vor der Verlegung sichern. Nur beim ersten Mal: Wird ein schon verlegtes Spiel
  //    erneut verschoben, bleibt die Sicherung vom ursprünglichen Termin erhalten.
  const sicherungMoeglich = "verlegt_sicherung" in spiel;
  let sicherung = null;
  if (sicherungMoeglich) {
    if (spiel.verlegt) {
      sicherung = spiel.verlegt_sicherung ?? null;
    } else {
      const { data: alt, error: altFehler } = await supabase
        .from("spielerplanung_meldungen")
        .select(MELDUNG_SPALTEN)
        .eq("spiel_id", spiel.id);
      if (altFehler) return { fehler: `Die bisherigen Rückmeldungen konnten nicht gesichert werden: ${altFehler.message}`, hinweise };
      sicherung = { version: 1, am: new Date().toISOString(), meldungen: alt ?? [], zustand: spielZustandFuerSicherung(spiel) };
    }
  }

  // 2. Heimrecht tauschen: Heim- und Gastteam wechseln die Plätze, die Halle gehört zum Heimteam
  let tauschFelder = {};
  if (tauschenJetzt) {
    tauschFelder = {
      ist_heimspiel: !spiel.ist_heimspiel,
      heimteam: spiel.gastteam,
      gastteam: spiel.heimteam,
      // Merker für den Abgleich mit dem Verband (fetch-spielplan), damit das Spiel nicht doppelt angelegt wird
      heim_getauscht: !spiel.heim_getauscht,
    };
    if ("spielort_adresse" in spiel) {
      const { data: schwester } = await supabase
        .from("verbands_spiele")
        .select("spielort_name, spielort_adresse, spielort_hinweis")
        .eq("saison_id", spiel.saison_id)
        .eq("heimteam", spiel.gastteam)
        .not("spielort_adresse", "is", null)
        .limit(1);
      tauschFelder = {
        ...tauschFelder,
        spielort_name: schwester?.[0]?.spielort_name ?? null,
        spielort_adresse: schwester?.[0]?.spielort_adresse ?? null,
        spielort_hinweis: schwester?.[0]?.spielort_hinweis ?? null,
      };
    }
  }

  // 3. Speichern — und prüfen, ob die Datenbank die Änderung wirklich übernommen hat.
  //    Eine Datenbank-Regel kann sie ohne Fehlermeldung verwerfen; dann kommt hier nichts zurück.
  const { data: gespeichert, error } = await supabase
    .from("verbands_spiele")
    .update({
      verlegt: true,
      verlegt_auf: neuerIso,
      verlegt_grund: grund || null,
      verlegt_von: profil.id,
      verlegt_am: new Date().toISOString(),
      ...(sicherungMoeglich ? { verlegt_sicherung: sicherung } : {}),
      ...tauschFelder,
    })
    .eq("id", spiel.id)
    .select("id");
  if (error) {
    // 23505 = doppelter Eintrag: Das Spiel gibt es mit vertauschtem Heim- und Gastteam schon (z. B. durch einen früheren Spielplan-Abgleich)
    const doppelt = error.code === "23505" || /duplicate key|natural_key/i.test(error.message ?? "");
    return {
      fehler: doppelt
        ? "Dieses Spiel gibt es in der Datenbank schon mit vertauschtem Heim- und Gastteam — vermutlich ein doppelter Eintrag aus dem Spielplan-Abgleich. Es wurde nichts geändert und keine Rückmeldung zurückgesetzt. Bitte den Admin informieren."
        : error.message,
      hinweise,
    };
  }
  if (!gespeichert || gespeichert.length === 0) {
    return {
      fehler:
        "Die Datenbank hat die Verlegung nicht übernommen (vermutlich fehlt die Berechtigung für dieses Spiel). " +
        "Es wurde nichts geändert, und keine Rückmeldung wurde zurückgesetzt.",
      hinweise,
    };
  }
  if (!sicherungMoeglich) {
    hinweise.push("Die Verlegung lässt sich später nicht mit der alten Spielerplanung rückgängig machen (die Datenbank-Spalte dafür fehlt noch).");
  }

  // 4. Erst jetzt Rückmeldungen zurücksetzen. Krankmeldungen bleiben, wenn der Spieler auch am neuen Termin noch krank ist.
  const { error: loeschFehler } = await supabase
    .from("spielerplanung_meldungen")
    .delete()
    .eq("spiel_id", spiel.id)
    .neq("status", "krank");
  if (loeschFehler) hinweise.push(`Rückmeldungen konnten nicht zurückgesetzt werden: ${loeschFehler.message}`);

  if (neuerIso) {
    const tag = tagesSchluessel(neuerIso);
    const { data: krankDaten } = await supabase
      .from("abwesenheiten")
      .select("spieler_id")
      .eq("grund", "krank")
      .lte("von", tag)
      .gte("bis", tag);
    const weiterKrank = [...new Set((krankDaten ?? []).map((k) => k.spieler_id))];
    let krankLoeschen = supabase.from("spielerplanung_meldungen").delete().eq("spiel_id", spiel.id).eq("status", "krank");
    if (weiterKrank.length > 0) krankLoeschen = krankLoeschen.not("spieler_id", "in", `(${weiterKrank.join(",")})`);
    const { error: krankFehler } = await krankLoeschen;
    if (krankFehler) hinweise.push(`Krankmeldungen konnten nicht angepasst werden: ${krankFehler.message}`);

    // Mannschaft informieren: Das Spiel wurde verlegt, bitte alle neu eintragen
    supabase.functions.invoke("notify-spielverlegung", {
      body: {
        spielId: spiel.id,
        neuerTermin: neuerIso,
        altesDatum: spiel.datum,
        grund: grund || null,
        mannschaftId,
        ortGeaendert: tauschenJetzt,
      },
    }); // bewusst nicht awaited
  }

  return { fehler: null, hinweise, tauschen: tauschenJetzt };
}

// Verlegung zurücknehmen: Termin und Spielort wie vorher, die damaligen Rückmeldungen wieder da.
async function verlegungRueckgaengigAusfuehren({ spiel, mannschaftId, mailSenden }) {
  const hinweise = [];
  const sicherung = spiel.verlegt_sicherung ?? null;

  const felder = {
    verlegt: false,
    verlegt_auf: null,
    verlegt_grund: null,
    verlegt_von: null,
    verlegt_am: null,
    ...("verlegt_sicherung" in spiel ? { verlegt_sicherung: null } : {}),
    ...(sicherung?.zustand ?? {}), // Heim/Auswärts, Halle usw. wie vor der Verlegung
  };
  const { data: geaendert, error } = await supabase.from("verbands_spiele").update(felder).eq("id", spiel.id).select("id");
  if (error) return { fehler: error.message, hinweise };
  if (!geaendert || geaendert.length === 0) {
    return { fehler: "Die Datenbank hat die Änderung nicht übernommen (vermutlich fehlt die Berechtigung für dieses Spiel).", hinweise };
  }

  if (Array.isArray(sicherung?.meldungen)) {
    // Antworten, die inzwischen für den Ersatztermin kamen, gelten nicht mehr — die alten kommen zurück
    const { error: loeschFehler } = await supabase.from("spielerplanung_meldungen").delete().eq("spiel_id", spiel.id);
    if (loeschFehler) {
      hinweise.push(`Die alten Rückmeldungen konnten nicht wiederhergestellt werden: ${loeschFehler.message}`);
    } else if (sicherung.meldungen.length > 0) {
      const { error: zurueckFehler } = await supabase
        .from("spielerplanung_meldungen")
        .upsert(sicherung.meldungen, { onConflict: "spiel_id,spieler_id" });
      if (zurueckFehler) hinweise.push(`Die alten Rückmeldungen konnten nicht wiederhergestellt werden: ${zurueckFehler.message}`);
    }
  } else {
    hinweise.push("Die alten Rückmeldungen lassen sich nicht wiederherstellen: Für diese Verlegung wurde keine Sicherung angelegt.");
  }

  if (mailSenden) {
    supabase.functions.invoke("notify-spielverlegung", {
      body: { spielId: spiel.id, rueckgaengig: true, altesDatum: spiel.datum, mannschaftId },
    }); // bewusst nicht awaited
  }
  return { fehler: null, hinweise, wiederhergestellt: Array.isArray(sicherung?.meldungen) };
}

function tagesSchluessel(datum) {
  const d = new Date(datum);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Wer am Spieltag krank ist oder Urlaub hat, wird gar nicht erst als Aushilfe
// angefragt — er könnte ohnehin nicht. Lässt sich die Abwesenheitsliste nicht
// lesen, wird niemand gefiltert, dann geht die Anfrage wie früher an alle.
async function ohneAbwesende(empfaengerIds, termin) {
  if (!termin || empfaengerIds.length === 0) return empfaengerIds;
  const tag = tagesSchluessel(termin);
  const { data } = await supabase
    .from("abwesenheiten")
    .select("spieler_id")
    .lte("von", tag)
    .gte("bis", tag);
  const abwesend = new Set((data ?? []).map((a) => a.spieler_id));
  const uebrig = empfaengerIds.filter((id) => !abwesend.has(id));
  return uebrig.length > 0 ? uebrig : empfaengerIds;
}

function wochentagKurz(datum) {
  return new Date(datum).toLocaleDateString("de-DE", { weekday: "short" });
}

// Freie Ausweichtermine für ein zu verlegendes Spiel finden
async function verlegungsTermineFinden(spiel, mannschaftId) {
  const original = new Date(spiel.datum);
  if (isNaN(original)) return [];

  // Alle Spiele aller Mannschaften in den aktiven Saisons = belegte Tage
  const { data: aktiveSaisons } = await supabase.from("saisons").select("id, mannschaft_id").eq("aktiv", true);
  const saisonIds = (aktiveSaisons ?? []).map((s) => s.id);
  const belegt = new Set();

  if (saisonIds.length > 0) {
    const { data: alleSpiele } = await supabase.from("verbands_spiele").select("datum, verlegt_auf").in("saison_id", saisonIds);
    (alleSpiele ?? []).forEach((s) => { const d = effektivesSpielDatum(s); if (d) belegt.add(tagesSchluessel(d)); });
  }

  // Kalendertermine der eigenen Mannschaft (und vereinsweite Termine) ebenfalls meiden
  const { data: termine } = await supabase.from("kalender_ereignisse").select("datum, mannschaft_id");
  (termine ?? []).forEach((t) => {
    if (!t.datum) return;
    if (t.mannschaft_id && t.mannschaft_id !== mannschaftId) return;
    belegt.add(tagesSchluessel(t.datum));
  });

  const wochentagSpieltag = original.getDay();
  const fruehestens = new Date();
  fruehestens.setDate(fruehestens.getDate() + 7); // mindestens eine Woche Vorlauf
  const von = new Date(Math.max(fruehestens.getTime(), original.getTime() - 28 * 24 * 60 * 60 * 1000));
  const bis = new Date(original.getTime() + 70 * 24 * 60 * 60 * 1000);

  const kandidaten = [];
  for (let tag = new Date(von); tag <= bis; tag.setDate(tag.getDate() + 1)) {
    const wochentag = tag.getDay();
    // Erste Wahl: regulärer Spieltag. Zweite Wahl: Wochenende.
    const rang = wochentag === wochentagSpieltag ? 0 : (wochentag === 6 || wochentag === 0) ? 1 : null;
    if (rang === null) continue;
    if (belegt.has(tagesSchluessel(tag))) continue;
    const kandidat = new Date(tag);
    kandidat.setHours(original.getHours(), original.getMinutes(), 0, 0);
    kandidaten.push({ datum: kandidat, rang, abstand: Math.abs(kandidat.getTime() - original.getTime()) });
  }

  kandidaten.sort((a, b) => a.rang - b.rang || a.abstand - b.abstand);
  return kandidaten
    .slice(0, VERLEGUNG_MAX_VORSCHLAEGE)
    .sort((a, b) => a.datum.getTime() - b.datum.getTime())
    .map((k) => k.datum);
}

function UmfrageEskalation({ profil }) {
  useEffect(() => {
    if (!profil?.ist_admin && !istTeamLeiter(profil)) return;
    let abgebrochen = false;

    (async () => {
      // Maßgeblich ist das je Umfrage gespeicherte Enddatum, nicht mehr eine feste
      // Frist — die Laufzeit wird beim Anlegen individuell festgelegt.
      const jetztIso = new Date().toISOString();
      const { data: aushilfen } = await supabase
        .from("umfragen")
        .select("*")
        .eq("art", "aushilfe")
        .eq("eskalation_erledigt", false);
      if (abgebrochen || !aushilfen || aushilfen.length === 0) return;

      for (const umfrage of aushilfen) {
        const [{ data: antworten }, { data: ziele }] = await Promise.all([
          supabase.from("umfrage_antworten").select("spieler_id, ausgewaehlte_optionen").eq("umfrage_id", umfrage.id),
          supabase.from("umfrage_ziele").select("spieler_id").eq("umfrage_id", umfrage.id),
        ]);

        const zusagen = (antworten ?? []).filter((a) =>
          istZusage(a, umfrage)
        );

        // Es hat jemand zugesagt → alles gut, keine Eskalation nötig.
        if (zusagen.length > 0) {
          await supabase.from("umfragen").update({ eskalation_erledigt: true }).eq("id", umfrage.id);
          continue;
        }

        const fristAbgelaufen = Boolean(umfrage.endet_am) && umfrage.endet_am <= jetztIso;
        const alleHabenAbgesagt =
          (ziele ?? []).length > 0 && (antworten ?? []).length >= (ziele ?? []).length;
        if (!fristAbgelaufen && !alleHabenAbgesagt) continue;

        // Für ein Spiel können mehrere Mannschaften parallel gefragt worden sein.
        // Erst wenn keine davon etwas bringt, wird verlegt.
        const geschwister = aushilfen.filter(
          (a) => a.bezug_spiel_id === umfrage.bezug_spiel_id && a.id !== umfrage.id
        );
        if (geschwister.length > 0) {
          const { data: geschwisterAntworten } = await supabase
            .from("umfrage_antworten")
            .select("umfrage_id, spieler_id, ausgewaehlte_optionen")
            .in("umfrage_id", geschwister.map((g) => g.id));

          // Läuft eine Parallel-Anfrage noch? Dann abwarten.
          const nochOffen = geschwister.some(
            (g) => !g.endet_am || g.endet_am > jetztIso
          );
          if (nochOffen) continue;

          // Hat dort jemand zugesagt? Dann ist die Lücke gefüllt.
          const zusageWoanders = geschwister.some((g) =>
            (geschwisterAntworten ?? [])
              .filter((a) => a.umfrage_id === g.id)
              .some((a) => istZusage(a, g))
          );
          if (zusageWoanders) {
            await supabase.from("umfragen").update({ eskalation_erledigt: true }).eq("id", umfrage.id);
            continue;
          }
        }

        // Ist bereits eine Aushilfe eingeplant, ist nichts mehr zu tun.
        const { data: bereitsEingeplant } = await supabase
          .from("spiel_aushilfen")
          .select("spieler_id")
          .eq("spiel_id", umfrage.bezug_spiel_id)
          .limit(1);
        if (bereitsEingeplant && bereitsEingeplant.length > 0) {
          await supabase.from("umfragen").update({ eskalation_erledigt: true }).eq("id", umfrage.id);
          continue;
        }

        // Wurde für dieses Spiel schon eine Verlegungs-Umfrage angelegt? Dann nicht noch eine.
        const { data: schonVerlegt } = await supabase
          .from("umfragen")
          .select("id")
          .eq("art", "verlegung")
          .eq("bezug_spiel_id", umfrage.bezug_spiel_id)
          .limit(1);
        if (schonVerlegt && schonVerlegt.length > 0) {
          await supabase.from("umfragen").update({ eskalation_erledigt: true }).eq("id", umfrage.id);
          continue;
        }

        // Es wird NICHT mehr automatisch eine Umfrage an die Mannschaft geschickt. Stattdessen wird die
        // Mannschaftsführung gefragt, ob eine Terminumfrage zur Verlegung gestartet werden soll.
        if (!umfrage.bezug_spiel_id || !umfrage.ziel_mannschaft_id) continue;
        const { data: spiel } = await supabase.from("verbands_spiele").select("*").eq("id", umfrage.bezug_spiel_id).maybeSingle();
        const spielTermin = spiel ? effektivesSpielDatum(spiel) : null;
        if (!spiel || !spielTermin || new Date(spielTermin) < new Date()) {
          // Das Spiel gibt es nicht mehr oder es ist schon vorbei — nichts mehr zu entscheiden
          await supabase.from("umfragen").update({ eskalation_erledigt: true }).eq("id", umfrage.id).eq("eskalation_erledigt", false);
          continue;
        }

        // Wettlauf vermeiden: nur wer die Markierung setzt, löst die Rückfrage aus.
        const { data: markiert } = await supabase
          .from("umfragen")
          .update({ eskalation_erledigt: true, endet_am: new Date().toISOString(), verlegung_rueckfrage: "offen" })
          .eq("id", umfrage.id)
          .eq("eskalation_erledigt", false)
          .select("id");
        if (!markiert || markiert.length === 0) continue;

        supabase.functions.invoke("notify-verlegung-rueckfrage", { body: { umfrageId: umfrage.id } }); // bewusst nicht awaited
      }
    })();

    return () => { abgebrochen = true; };
  }, [profil?.id]);

  return null;
}

/* ---------- Rückfrage: Soll das Spiel verlegt werden? ----------
   Hat bei einer Aushilfe-Anfrage niemand zugesagt, schickt die App NICHT von sich aus eine Umfrage raus.
   Sie fragt hier die Mannschaftsführung. Die sieht die vorgeschlagenen Termine, wählt aus (oder ergänzt einen
   eigenen) und startet die Umfrage selbst — oder lässt das Spiel, wie es ist. */

function VerlegungsRueckfragen({ profil, mannschaftId = null, onPruefen }) {
  const [karten, setKarten] = useState([]);
  const [beschaeftigt, setBeschaeftigt] = useState(null);

  async function laden() {
    if (!profil?.ist_admin && !istTeamLeiter(profil)) return setKarten([]);
    const { data: offene } = await supabase
      .from("umfragen")
      .select("id, bezug_spiel_id, ziel_mannschaft_id")
      .eq("art", "aushilfe")
      .eq("verlegung_rueckfrage", "offen");
    const passende = (offene ?? []).filter(
      (u) => u.bezug_spiel_id && darfMannschaftVerwalten(profil, u.ziel_mannschaft_id) && (!mannschaftId || u.ziel_mannschaft_id === mannschaftId)
    );
    if (passende.length === 0) return setKarten([]);

    const spielIds = [...new Set(passende.map((u) => u.bezug_spiel_id))];
    const [{ data: spiele }, { data: verlegungen }, { data: teams }] = await Promise.all([
      supabase.from("verbands_spiele").select("*").in("id", spielIds),
      supabase.from("umfragen").select("bezug_spiel_id").eq("art", "verlegung").in("bezug_spiel_id", spielIds),
      supabase.from("mannschaften").select("id, name"),
    ]);
    const schonUmfrage = new Set((verlegungen ?? []).map((v) => v.bezug_spiel_id));
    const liste = [];
    const gesehen = new Set();
    for (const u of passende) {
      const spiel = (spiele ?? []).find((x) => x.id === u.bezug_spiel_id);
      if (!spiel || gesehen.has(spiel.id) || schonUmfrage.has(spiel.id) || spiel.verlegt) continue;
      const termin = effektivesSpielDatum(spiel);
      if (!termin || new Date(termin) < new Date()) continue;
      gesehen.add(spiel.id);
      liste.push({ umfrageId: u.id, spiel, mannschaftId: u.ziel_mannschaft_id, team: (teams ?? []).find((t) => t.id === u.ziel_mannschaft_id)?.name ?? "" });
    }
    liste.sort((a, b) => effektivesSpielDatum(a.spiel).localeCompare(effektivesSpielDatum(b.spiel)));
    setKarten(liste);
  }

  useEffect(() => { laden(); }, [profil?.id, mannschaftId]);

  async function ablehnen(karte) {
    if (!window.confirm("Das Spiel bleibt unverändert, und es wird niemand angeschrieben. Die Rückfrage verschwindet. Okay?")) return;
    setBeschaeftigt(karte.umfrageId);
    await supabase.from("umfragen").update({ verlegung_rueckfrage: "abgelehnt" }).eq("id", karte.umfrageId);
    setBeschaeftigt(null);
    laden();
  }

  if (karten.length === 0) return null;

  return (
    <div className="space-y-3">
      {karten.map((k) => {
        const termin = effektivesSpielDatum(k.spiel);
        const gegner = k.spiel.ist_heimspiel ? k.spiel.gastteam : k.spiel.heimteam;
        return (
          <div key={k.umfrageId} className="rounded-lg border p-4" style={{ background: "#FFF7F1", borderColor: COLORS.orange }}>
            <p className="text-sm font-bold" style={{ color: COLORS.anthracite }}>Soll das Spiel verlegt werden?</p>
            <p className="text-xs text-gray-600 mt-1 leading-relaxed">
              {k.team ? `${k.team}: ` : ""}{k.spiel.ist_heimspiel ? "Heimspiel" : "Auswärtsspiel"} gegen {gegner} am {wochentagLang(termin)}, {formatDatum(termin)}
              {uhrzeit(termin) ? ` um ${uhrzeit(termin)} Uhr` : ""}. Bei der Aushilfe-Anfrage hat sich niemand gemeldet.
              Du entscheidest, ob eine Terminumfrage zur Verlegung gestartet wird — es wird nichts automatisch verschickt.
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              <button
                onClick={() => onPruefen?.(k.spiel, k.mannschaftId)}
                className="px-3 py-2 rounded-md text-white text-xs font-semibold"
                style={{ background: COLORS.orange }}
              >
                Ja, Termine auswählen
              </button>
              <button
                onClick={() => ablehnen(k)}
                disabled={beschaeftigt === k.umfrageId}
                className="px-3 py-2 rounded-md text-xs border font-semibold bg-white"
              >
                Nein, Spiel bleibt
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Mannschaftsübersicht: nächstes Spiel & Zusagen aller Mannschaften ---------- */

function MannschaftsUebersicht({ profil }) {
  const [uebersicht, setUebersicht] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [sendenLadendId, setSendenLadendId] = useState(null);
  const [gesendetIds, setGesendetIds] = useState([]);
  const [anfrageDialog, setAnfrageDialog] = useState(null);

  async function laden() {
    setLadend(true);
    const { data: mannschaften } = await supabase
      .from("mannschaften")
      .select("*")
      .order("hierarchie_stufe", { ascending: true, nullsFirst: false });
    const liste = mannschaften ?? [];

    const ergebnisse = await Promise.all(
      liste.map(async (m) => {
        const { data: saison } = await supabase
          .from("saisons")
          .select("id")
          .eq("mannschaft_id", m.id)
          .eq("aktiv", true)
          .maybeSingle();
        if (!saison) return { mannschaft: m, spiel: null, jaAnzahl: 0, aushilfenAnzahl: 0, anfrageLaeuft: false };

        const { data: saisonSpiele } = await supabase.from("verbands_spiele").select("*").eq("saison_id", saison.id);
        const spiel = naechstesAnstehendesSpiel(saisonSpiele);
        if (!spiel) return { mannschaft: m, spiel: null, jaAnzahl: 0, aushilfenAnzahl: 0, anfrageLaeuft: false };

        // Zusagen, eingeplante Aushilfen und bereits gestellte Anfragen zusammen holen —
        // ohne die Aushilfen meldet das Dashboard "es fehlt jemand", obwohl der
        // Ersatz über die Spielerplanung längst bestätigt wurde.
        const [{ data: meldungen }, { data: aushilfenDaten }, { data: anfragenDaten }] = await Promise.all([
          supabase.from("spielerplanung_meldungen").select("spieler_id, status").eq("spiel_id", spiel.id),
          supabase.from("spiel_aushilfen").select("spieler_id").eq("spiel_id", spiel.id),
          supabase.from("umfragen").select("id, aktiv").eq("art", "aushilfe").eq("bezug_spiel_id", spiel.id),
        ]);

        const jaIds = (meldungen ?? []).filter((x) => x.status === "ja").map((x) => x.spieler_id);
        const helferIds = [...new Set((aushilfenDaten ?? []).map((a) => a.spieler_id))];
        const jaAnzahl = new Set([...jaIds, ...helferIds]).size;

        return {
          mannschaft: m,
          spiel,
          jaAnzahl,
          aushilfenAnzahl: helferIds.length,
          anfrageLaeuft: (anfragenDaten ?? []).some((a) => a.aktiv !== false),
        };
      })
    );

    setUebersicht(ergebnisse);
    setLadend(false);
  }

  useEffect(() => { laden(); }, []);

  // Schritt 1: Auswahl der Mannschaften und der Laufzeit
  function anfrageOeffnen(eintrag, moeglicheMannschaften, fehlend) {
    const termin = effektivesSpielDatum(eintrag.spiel);
    setAnfrageDialog({
      eintrag,
      fehlend,
      termin,
      mannschaften: moeglicheMannschaften,
      maxTage: aushilfeMaxTage(termin),
      gegner: eintrag.spiel.ist_heimspiel ? eintrag.spiel.gastteam : eintrag.spiel.heimteam,
      datumText: `${wochentagLang(termin)}, ${formatDatum(termin)}`,
      zeit: uhrzeit(termin),
    });
  }

  // Schritt 2: je gewählter Mannschaft eine eigene Umfrage anlegen
  async function anfrageSenden({ mannschaftIds, tage }) {
    const info = anfrageDialog;
    if (!info) return;
    setAnfrageDialog(null);

    const { eintrag, fehlend, termin, gegner, datumText, zeit } = info;
    setSendenLadendId(eintrag.mannschaft.id);

    const frist = new Date(Date.now() + tage * 24 * 60 * 60 * 1000);
    const anzahlText = fehlend === 1 ? "wird noch 1 Spieler" : `werden noch ${fehlend} Spieler`;
    const gefragt = info.mannschaften.filter((m) => mannschaftIds.includes(m.id));
    let mindestensEine = false;

    for (const ziel of gefragt) {
      const { data: neueUmfrage, error } = await supabase
        .from("umfragen")
        .insert({
          titel: `Aushilfe ${wochentagKurz(termin)}, ${formatDatum(termin)} gegen ${gegner} — ${eintrag.mannschaft.name} braucht ${fehlend === 1 ? "1 Spieler" : `${fehlend} Spieler`}`,
          beschreibung: `Für das Spiel gegen ${gegner} am ${datumText}${zeit ? ` um ${zeit}` : ""} ${anzahlText} gebraucht (${eintrag.spiel.ist_heimspiel ? "Heimspiel" : "Auswärtsspiel"}). Hast du an dem Tag Zeit auszuhelfen? Der Mannschaftsführer meldet sich, wenn du eingeplant wirst. (Die Umfrage endet automatisch am ${formatDatum(frist.toISOString())}.)`,
          optionen: ["Ja, ich kann aushelfen", "Nein, leider nicht"],
          mehrfachauswahl: false,
          erstellt_von: profil.id,
          // Sichtbarkeit auf die gefragte Mannschaft begrenzen
          mannschaft_id: ziel.id,
          art: "aushilfe",
          bezug_spiel_id: eintrag.spiel.id,
          ziel_mannschaft_id: eintrag.mannschaft.id,
          endet_am: frist.toISOString(),
        })
        .select()
        .single();

      if (error || !neueUmfrage) continue;

      const { data: spielerUnten } = await supabase.from("profiles").select("id").eq("mannschaft_id", ziel.id);
      const empfaengerIds = await ohneAbwesende((spielerUnten ?? []).map((s) => s.id), termin);
      if (empfaengerIds.length > 0) {
        await supabase.from("umfrage_ziele").insert(empfaengerIds.map((spieler_id) => ({ umfrage_id: neueUmfrage.id, spieler_id })));
        supabase.functions.invoke("notify-neue-umfrage", {
          body: { umfrageId: neueUmfrage.id, titel: neueUmfrage.titel, beschreibung: neueUmfrage.beschreibung, empfaengerIds },
        }); // bewusst nicht awaited
      }
      mindestensEine = true;
    }

    if (mindestensEine) setGesendetIds((prev) => [...prev, eintrag.mannschaft.id]);
    setSendenLadendId(null);
  }

  if (ladend) return <Leerzustand text="Lade Mannschaftsübersicht…" />;
  if (uebersicht.length === 0) return null;

  return (
    <div className="bg-white rounded-lg border p-5">
      {anfrageDialog && (
        <AushilfeAnfrageDialog
          info={anfrageDialog}
          onAbbrechen={() => setAnfrageDialog(null)}
          onSenden={anfrageSenden}
        />
      )}
      <SectionLabel icon={Users}>Nächste Spiele aller Mannschaften</SectionLabel>
      <div className="space-y-3">
        {uebersicht.map((eintrag) => {
          const { mannschaft, spiel, jaAnzahl, aushilfenAnzahl = 0, anfrageLaeuft = false } = eintrag;
          const benoetigt = mannschaft.benoetigte_spieler ?? 4;
          const fehlend = spiel ? Math.max(0, benoetigt - jaAnzahl) : 0;
          // Alle tiefer eingestuften Mannschaften kommen als Aushilfe infrage,
          // nicht nur die direkt darunter liegende.
          const moeglicheAushilfen = mannschaft.hierarchie_stufe
            ? uebersicht
                .map((e) => e.mannschaft)
                .filter((m) => (m.hierarchie_stufe ?? 0) > mannschaft.hierarchie_stufe)
                .sort((a, b) => (a.hierarchie_stufe ?? 0) - (b.hierarchie_stufe ?? 0))
            : [];

          return (
            <div key={mannschaft.id} className="border rounded-md p-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-medium text-sm" style={{ color: COLORS.anthracite }}>{mannschaft.name}</span>
                {spiel && (
                  <span
                    className="text-xs px-2 py-0.5 rounded-full font-semibold"
                    style={fehlend > 0 ? { background: COLORS.orange, color: "white" } : { background: "#E4F2EE", color: COLORS.petrol }}
                  >
                    {jaAnzahl}/{benoetigt} zugesagt
                  </span>
                )}
              </div>
              {spiel ? (
                <>
                  <p className="text-xs text-gray-500 mt-1">
                    {formatDatum(spiel.datum)} · gegen {spiel.ist_heimspiel ? spiel.gastteam : spiel.heimteam}
                  </p>
                  {aushilfenAnzahl > 0 && (
                    <p className="text-[11px] mt-0.5" style={{ color: COLORS.petrol }}>
                      ✓ {aushilfenAnzahl === 1 ? "1 Aushilfe eingeplant" : `${aushilfenAnzahl} Aushilfen eingeplant`} (mitgezählt)
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-gray-400 mt-1">Kein anstehendes Spiel terminiert.</p>
              )}

              {spiel && fehlend > 0 && darfMannschaftVerwalten(profil, mannschaft.id) && (
                moeglicheAushilfen.length > 0 ? (
                  gesendetIds.includes(mannschaft.id) ? (
                    <p className="text-xs mt-2" style={{ color: COLORS.petrol }}>Aushilfe-Anfrage verschickt.</p>
                  ) : anfrageLaeuft ? (
                    // Für dieses Spiel läuft schon eine Aushilfe-Anfrage — sonst
                    // gingen zweite Umfrage und zweite E-Mail an alle raus.
                    <p className="text-xs mt-2 text-gray-500">
                      Eine Aushilfe-Anfrage läuft bereits — Stand und Auswahl siehst du in der Spielerplanung.
                    </p>
                  ) : (
                    <>
                    <button
                      onClick={() => anfrageOeffnen(eintrag, moeglicheAushilfen, fehlend)}
                      disabled={sendenLadendId === mannschaft.id}
                      className="text-xs mt-2 px-3 py-1.5 rounded-md text-white font-semibold"
                      style={{ background: COLORS.orangeDeep, opacity: sendenLadendId === mannschaft.id ? 0.6 : 1 }}
                    >
                      {sendenLadendId === mannschaft.id ? "Sende…" : "Aushilfe anfragen"}
                    </button>
                    <p className="text-[11px] text-gray-400 mt-1 flex items-start gap-1">
                      <Mail size={11} className="mt-0.5 shrink-0" />
                      <span>
                        Du wählst im nächsten Schritt, welche Mannschaft gefragt wird
                        ({moeglicheAushilfen.map((m) => m.name).join(", ")}) und wie lange die Anfrage läuft.
                        Die Spieler bekommen sie zusätzlich per E-Mail.
                      </span>
                    </p>
                    </>
                  )
                ) : (
                  <p className="text-xs mt-2 text-gray-400">Keine tiefere Mannschaft hinterlegt, die aushelfen könnte.</p>
                )
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Tabelle ---------- */

function Tabelle({ saison, profil }) {
  const [zeilen, setZeilen] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [aktualisiertLadend, setAktualisiertLadend] = useState(false);
  const [status, setStatus] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [kader, setKader] = useState([]); // Spielerwerte aller Mannschaften (aus der XML-Schnittstelle)
  const [gegnerIds, setGegnerIds] = useState([]);
  const [offenTeam, setOffenTeam] = useState(null);
  const [spielerLadend, setSpielerLadend] = useState(false);
  const [spielerBericht, setSpielerBericht] = useState(null);
  const [idText, setIdText] = useState("");
  const [idsOffen, setIdsOffen] = useState(false);
  const darfVerwalten = darfMannschaftVerwalten(profil, saison.mannschaft_id);

  async function laden(still = false) {
    if (!still) setLadend(true);
    const { data } = await supabase.from("tabelle").select("*").eq("saison_id", saison.id).order("platz");
    setZeilen(data ?? []);
    setLadend(false);
    const [k, g] = await Promise.all([
      supabase.from("team_spieler").select("*").eq("saison_id", saison.id).order("reihenfolge"),
      supabase.from("gegner_teams").select("team, ttlive_team_id").eq("saison_id", saison.id),
    ]);
    setKader(k.data ?? []);
    setGegnerIds(g.data ?? []);
  }

  // Spielerwerte (Einsätze, Paarkreuz-Bilanzen, LPZ) aller Mannschaften der Staffel aus der XML-Schnittstelle holen.
  // Mit ids werden zuvor die Team-IDs der Gegner hinterlegt (Links oder Zahlen).
  async function spielerAktualisieren(ids = null) {
    setSpielerLadend(true);
    setSpielerBericht(null);
    const { data, error } = await supabase.functions.invoke("fetch-teamspieler", { body: { saisonId: saison.id, ...(ids ? { ids } : {}) } });
    setSpielerLadend(false);
    if (error || data?.error) {
      setSpielerBericht({ fehler: await echteFehlermeldung(error, data) });
      return;
    }
    setSpielerBericht(data);
    if (ids) setIdText("");
    laden(true);
  }

  async function aktualisieren({ automatisch = false } = {}) {
    if (!automatisch) setFehler(null);
    autoAktualisierungMerken(`tabelle-${saison.id}`);
    setAktualisiertLadend(true);
    const { data, error } = await supabase.functions.invoke("fetch-tabelle", { body: { saisonId: saison.id } });
    setAktualisiertLadend(false);
    if (error || data?.error) {
      // Beim automatischen Abruf im Hintergrund keine Fehlermeldung zeigen —
      // die bereits vorhandenen Daten bleiben einfach stehen.
      if (!automatisch) {
        setStatus(null);
        setFehler(await echteFehlermeldung(error, data));
      }
      return;
    }
    setFehler(null);
    setStatus(abrufStatus(data));
    laden(true);
  }

  useEffect(() => {
    if (!saison) return;
    setStatus(null);
    let abgebrochen = false;
    (async () => {
      await laden();
      if (abgebrochen) return;
      if (autoAktualisierungFaellig(`tabelle-${saison.id}`)) aktualisieren({ automatisch: true });
    })();
    return () => { abgebrochen = true; };
  }, [saison]);

  const aktualisiertAm = zeilen[0]?.aktualisiert_am;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-gray-500 flex-wrap gap-2">
        <span>
          {saison.tabellen_url ? (
            <a href={saison.tabellen_url} target="_blank" rel="noreferrer" className="underline" style={{ color: COLORS.petrol }}>
              Quelle: tischtennislive.de
            </a>
          ) : (
            <span>Kein Tabellen-Link hinterlegt (siehe Einstellungen)</span>
          )}
        </span>
        <div className="flex items-center gap-3">
          {aktualisiertLadend ? (
            <span>Aktualisiere…</span>
          ) : (
            aktualisiertAm && <span>Aktualisiert: {new Date(aktualisiertAm).toLocaleString("de-DE")}</span>
          )}
          {darfMannschaftVerwalten(profil, saison.mannschaft_id) && (
            <button
              onClick={() => aktualisieren()}
              className="px-3 py-1 rounded-md text-white text-xs font-semibold"
              style={{ background: COLORS.orange, opacity: aktualisiertLadend ? 0.6 : 1 }}
              disabled={aktualisiertLadend}
            >
              {aktualisiertLadend ? "Lädt…" : "Jetzt aktualisieren"}
            </button>
          )}
        </div>
      </div>

      {fehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
      <AbrufStatus status={status} />

      {ladend ? (
        <Leerzustand text="Lade Tabelle…" />
      ) : zeilen.length === 0 ? (
        <Leerzustand text={profil.ist_admin ? 'Noch keine Tabelle vorhanden — oben auf "Jetzt aktualisieren" klicken.' : "Noch keine Tabelle vorhanden."} />
      ) : (
        <div className="bg-white rounded-lg border overflow-hidden">
          <table className="w-full text-sm">
            <thead style={{ background: COLORS.petrolDark }}>
              <tr className="text-white text-left">
                <th className="p-3 font-medium">#</th>
                <th className="p-3 font-medium">Mannschaft</th>
                <th className="p-2 font-medium text-center" title="Ausgetragene Begegnungen">ST</th>
                <th className="p-2 font-medium text-center">Spiele</th>
                <th className="p-2 font-medium text-center">Punkte</th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((t) => {
                const spieler = kader.filter((k) => k.mannschaft === t.team);
                const offen = offenTeam === t.team;
                const anzahlSpalten = 5;
                return (
                  <React.Fragment key={t.id}>
                    <tr
                      className="border-t cursor-pointer hover:bg-gray-50"
                      style={t.ist_eigenes_team ? { background: "#FCEEE7" } : {}}
                      onClick={() => setOffenTeam(offen ? null : t.team)}
                      aria-expanded={offen}
                    >
                      <td className="p-3">{t.platz}</td>
                      <td className="p-3 font-medium" style={t.ist_eigenes_team ? { color: COLORS.orangeDeep } : {}}>
                        <span className="inline-flex items-center gap-1">
                          {offen ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
                          {t.team}
                        </span>
                      </td>
                      <td className="p-2 text-center tabular-nums">{t.st ?? "–"}</td>
                      <td className="p-2 text-center tabular-nums whitespace-nowrap">
                        {t.spiele_gewonnen != null ? `${t.spiele_gewonnen}:${t.spiele_verloren}` : t.spiele}
                      </td>
                      <td className="p-2 text-center font-semibold tabular-nums whitespace-nowrap">
                        {t.punkte_plus != null ? `${t.punkte_plus}:${t.punkte_minus}` : t.punkte}
                      </td>
                    </tr>
                    {offen && (
                      <tr className="border-t bg-gray-50">
                        <td colSpan={anzahlSpalten} className="p-0">
                          <SpielerUebersicht spieler={spieler} team={t.team} hatId={gegnerIds.some((g) => g.team === t.team) || Boolean(t.ist_eigenes_team)} darfVerwalten={darfVerwalten} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {zeilen.length > 0 && (
        <p className="text-xs text-gray-400">Tippe auf eine Mannschaft, um ihre Spieler mit allen Werten zu sehen.</p>
      )}

      {darfVerwalten && zeilen.length > 0 && (
        <div className="bg-white rounded-lg border p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm font-semibold" style={{ color: COLORS.petrolDark }}>Spielerwerte der Mannschaften</p>
            <button
              onClick={() => spielerAktualisieren()}
              disabled={spielerLadend}
              className="px-3 py-1 rounded-md text-white text-xs font-semibold"
              style={{ background: COLORS.orange, opacity: spielerLadend ? 0.6 : 1 }}
            >
              {spielerLadend ? "Lädt…" : "Spielerwerte aktualisieren"}
            </button>
          </div>
          <p className="text-xs text-gray-500">
            Die Werte kommen aus der XML-Schnittstelle von TischtennisLive. Dafür braucht jede Mannschaft ihre Team-ID.
            {" "}Hinterlegt: {zeilen.filter((t) => t.ist_eigenes_team || gegnerIds.some((g) => g.team === t.team)).length} von {zeilen.length}.
          </p>
          <button className="text-xs underline" style={{ color: COLORS.petrol }} onClick={() => setIdsOffen(!idsOffen)}>
            {idsOffen ? "Team-IDs der Gegner schließen" : "Team-IDs der Gegner eintragen"}
          </button>
          {idsOffen && (
            <div className="space-y-2">
              <p className="text-xs text-gray-500">
                Auf tischtennislive.de die Mannschaft des Gegners öffnen und den Link (oder nur die Zahl nach „L3P=“) hier einfügen — eine pro Zeile. Die App erkennt selbst, zu welcher Mannschaft die ID gehört, und meldet es dir zurück.
              </p>
              <textarea
                value={idText}
                onChange={(e) => setIdText(e.target.value)}
                rows={4}
                className="w-full border rounded-md p-2 text-xs"
                placeholder={"137490\nhttps://bautzen.tischtennislive.de/?L1=Public&L2=Verein&L3=Mannschaften&L3P=137491"}
              />
              <button
                onClick={() => spielerAktualisieren(idText.split(/[\n,;\s]+/).map((x) => x.trim()).filter(Boolean))}
                disabled={spielerLadend || !idText.trim()}
                className="px-3 py-1 rounded-md text-white text-xs font-semibold"
                style={{ background: COLORS.petrol, opacity: spielerLadend || !idText.trim() ? 0.6 : 1 }}
              >
                IDs speichern und abrufen
              </button>
            </div>
          )}
          {spielerBericht?.fehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{spielerBericht.fehler}</p>}
          {spielerBericht && !spielerBericht.fehler && (
            <div className="text-xs space-y-0.5">
              <p style={{ color: COLORS.petrol }}><span className="font-bold">✓</span> {spielerBericht.anzahl ?? 0} Mannschaft(en) aktualisiert.</p>
              {(spielerBericht.zugeordnet ?? []).map((z, i) => (
                <p key={i} className={z.status === "ok" ? "text-gray-600" : ""} style={z.status === "ok" ? {} : { color: COLORS.orangeDeep }}>
                  {z.id ?? z.eingabe}: {z.mannschaft ? `${z.mannschaft} — ` : ""}{z.status === "ok" ? "zugeordnet" : z.status}
                </p>
              ))}
              {(spielerBericht.mannschaften ?? []).filter((m) => m.status !== "ok").map((m) => (
                <p key={m.team} style={{ color: COLORS.orangeDeep }}>{m.team}: {m.status}</p>
              ))}
              {(spielerBericht.fehlendeIds ?? []).length > 0 && (
                <p className="text-gray-500">Noch ohne Team-ID: {spielerBericht.fehlendeIds.join(", ")}</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Spieler einer Mannschaft mit allen Werten aus der XML-Schnittstelle (Position, Einsätze, Paarkreuz-Bilanzen, Gesamtbilanz, LPZ)
function SpielerUebersicht({ spieler, team, hatId, darfVerwalten }) {
  if (spieler.length === 0) {
    return (
      <p className="text-xs text-gray-500 p-3">
        {hatId
          ? "Für diese Mannschaft liegen noch keine Spielerwerte vor."
          : darfVerwalten
            ? "Für diese Mannschaft ist noch keine Team-ID hinterlegt — unten bei „Team-IDs der Gegner eintragen“ ergänzen."
            : "Für diese Mannschaft liegen noch keine Spielerwerte vor."}
      </p>
    );
  }
  const paarkreuz = ["pk1", "pk2", "pk3", "pk4"].filter((k) => spieler.some((s) => s[k]));
  const stand = spieler.map((s) => s.aktualisiert_am).filter(Boolean).sort().pop();
  const runde = spieler[0]?.runde;
  return (
    <div className="p-2 space-y-1">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="p-1.5 font-medium">Pos.</th>
              <th className="p-1.5 font-medium">Spieler</th>
              <th className="p-1.5 font-medium text-center">Einsätze</th>
              {paarkreuz.map((k) => <th key={k} className="p-1.5 font-medium text-center">{k.toUpperCase()}</th>)}
              <th className="p-1.5 font-medium text-center">Bilanz</th>
              <th className="p-1.5 font-medium text-center">LPZ</th>
            </tr>
          </thead>
          <tbody>
            {spieler.map((s) => (
              <tr key={`${s.position}-${s.name}`} className="border-t">
                <td className="p-1.5 whitespace-nowrap">{s.position || "–"}</td>
                <td className="p-1.5 font-medium">
                  {s.name}
                  {s.attribut && <span className="ml-1 text-gray-400 font-normal">({s.attribut})</span>}
                </td>
                <td className="p-1.5 text-center tabular-nums">{s.einsaetze ?? "–"}</td>
                {paarkreuz.map((k) => <td key={k} className="p-1.5 text-center tabular-nums whitespace-nowrap">{s[k] ?? "–"}</td>)}
                <td className="p-1.5 text-center tabular-nums whitespace-nowrap">
                  {s.gesamt_plus != null ? `${s.gesamt_plus}:${s.gesamt_minus ?? 0}` : "–"}
                </td>
                <td className="p-1.5 text-center font-semibold tabular-nums">{s.lpz ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-gray-400">
        {team} · {runde === 2 ? "Rückrunde" : "Vorrunde"}{stand ? ` · Stand ${new Date(stand).toLocaleString("de-DE")}` : ""} · Quelle: TischtennisLive (XML)
      </p>
    </div>
  );
}

/* ---------- Spielerplanung ---------- */

function Spielerplanung({ saison, profil, onOeffneUmfragen, zielVerlegungSpielId, onZielVerlegungVerbraucht, zielSpielId, onZielSpielVerbraucht }) {
  const [runde, setRunde] = useState("Hinrunde");
  const [spiele, setSpiele] = useState([]);
  const tabellenBehaelter = useRef(null); // waagerecht scrollender Bereich der Tabelle (Tablet/PC)
  const [gesprungenFuer, setGesprungenFuer] = useState(null); // Saison+Runde, für die schon zum nächsten Spiel gesprungen wurde
  const [rundeGeprueftFuer, setRundeGeprueftFuer] = useState(null); // Saison, für die schon geprüft wurde, ob die Hinrunde komplett gespielt ist
  const [hervorgehobenSpielId, setHervorgehobenSpielId] = useState(null); // kurz markiertes Spiel (Einsprung aus einer Mail)
  const [spieler, setSpieler] = useState([]);
  const [meldungen, setMeldungen] = useState({}); // { [spielId]: { [spielerId]: status } }
  const [benoetigteSpieler, setBenoetigteSpieler] = useState(4);
  const [ueberschneidungen, setUeberschneidungen] = useState({}); // { [datumTag]: [{mannschaftName, gegner, istHeimspiel}] }
  const [ladend, setLadend] = useState(true);
  const [aktualisiertLadend, setAktualisiertLadend] = useState(false);
  const [status, setStatus] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [verlegung, setVerlegung] = useState(null); // { spiel, datum, grund }
  const [verlegungLadend, setVerlegungLadend] = useState(false);
  const [verlegungFehler, setVerlegungFehler] = useState(null); // Meldung direkt im Formular, nicht oben auf der Seite
  const [schreibschutzAus, setSchreibschutzAus] = useState(false);
  const [aushilfen, setAushilfen] = useState([]);
  const [anfrageLadendId, setAnfrageLadendId] = useState(null);
  const [anfrageDialog, setAnfrageDialog] = useState(null); // Auswahl der Mannschaften + Laufzeit
  // Tiefer eingestufte Mannschaften — nur wenn es welche gibt, ist eine Aushilfe-Anfrage sinnvoll
  const [aushilfeMannschaften, setAushilfeMannschaften] = useState([]);
  const [abwesenheiten, setAbwesenheiten] = useState([]); // längere Ausfälle, z. B. krank oder Urlaub
  const [krankeAushilfen, setKrankeAushilfen] = useState([]); // Aushilfen, die sich für ein Spiel krank gemeldet haben
  const [anfragen, setAnfragen] = useState([]);
  const [aufstellungen, setAufstellungen] = useState({});
  const [aufstellungFuer, setAufstellungFuer] = useState(null);
  const [meldung, setMeldung] = useState([]);
  const [gesetztVon, setGesetztVon] = useState({}); // { "spielId:spielerId": { id, vorname } }
  const [gemeldetAm, setGemeldetAm] = useState({}); // { "spielId:spielerId": ISO-Zeit der letzten Änderung }
  const schreibschutzTimer = useRef(null);

  const darfPlanen = darfMannschaftVerwalten(profil, saison.mannschaft_id);
  // Bei fremden Mannschaften gibt es für mich nichts einzutragen — nur anzusehen
  const eigeneMannschaft = saison.mannschaft_id === profil.mannschaft_id;
  const [mannschaftsName, setMannschaftsName] = useState("TTV 97 Kamenz");

  useEffect(() => {
    if (!saison.mannschaft_id) return;
    supabase.from("mannschaften").select("name").eq("id", saison.mannschaft_id).maybeSingle()
      .then(({ data }) => { if (data?.name) setMannschaftsName(`TTV 97 Kamenz ${data.name}`); });
  }, [saison.mannschaft_id]);

  // Der Schreibschutz greift nach fünf Minuten ohne Eintrag wieder von selbst,
  // damit er nicht versehentlich dauerhaft offen bleibt.
  const SCHREIBSCHUTZ_DAUER_MS = 5 * 60 * 1000;

  function schreibschutzZeitVerlaengern() {
    if (schreibschutzTimer.current) clearTimeout(schreibschutzTimer.current);
    schreibschutzTimer.current = setTimeout(() => setSchreibschutzAus(false), SCHREIBSCHUTZ_DAUER_MS);
  }

  function schreibschutzUmschalten() {
    if (schreibschutzAus) {
      if (schreibschutzTimer.current) clearTimeout(schreibschutzTimer.current);
      setSchreibschutzAus(false);
      return;
    }
    setSchreibschutzAus(true);
    schreibschutzZeitVerlaengern();
  }

  useEffect(() => () => { if (schreibschutzTimer.current) clearTimeout(schreibschutzTimer.current); }, []);

  function verlegungOeffnen(spiel) {
    setFehler(null);
    setVerlegungFehler(null);
    setVerlegung({
      spiel,
      // Vorhandenen Ersatztermin, sonst den bisherigen Termin als Vorgabe (lokale Zeit, ohne Sekunden).
      // So ist das Feld nie leer und man sieht sofort, was man ändert.
      datum: lokalFuerEingabe(spiel.verlegt_auf ?? spiel.datum),
      grund: spiel.verlegt_grund ?? "",
      tauschen: false, // true = aus Heim wird Auswärts oder umgekehrt
      // Ein schon verlegtes Spiel wird direkt bearbeitet; sonst zuerst fragen, ob es schon einen Termin gibt
      schritt: spiel.verlegt ? "termin" : "frage", // "frage" | "termin" | "vorschlaege"
      vorschlaege: null,
      gewaehlt: [],
      vorschlaegeLaedt: false,
      vorschlaegeHinweise: [],
    });
  }

  // Aushilfe-Anfrage direkt aus der Spielerplanung heraus starten.
  // Schritt 1: prüfen und den Auswahldialog öffnen.
  async function aushilfeAnfragen(spiel) {
    setFehler(null);
    if (anfrageLadendId) return; // verhindert doppeltes Senden bei schnellem Tippen
    const fehlend = benoetigteSpieler - countJa(spiel.id);
    if (fehlend <= 0) return;

    // Läuft für dieses Spiel schon eine Anfrage? Sonst gehen Umfragen doppelt raus.
    const laufende = anfragen.find((a) => a.bezug_spiel_id === spiel.id && a.aktiv !== false);
    if (laufende) {
      const seit = new Date(laufende.erstellt_am).toLocaleString("de-DE", {
        day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
      });
      const text = laufende.zusagen > 0
        ? `Es läuft bereits eine Anfrage seit dem ${seit} Uhr mit ${laufende.zusagen} Zusage(n).\n\nNoch eine Anfrage senden? Die Spieler bekommen dann eine zweite Umfrage und eine zweite E-Mail.`
        : `Es läuft bereits eine Anfrage seit dem ${seit} Uhr, bisher ohne Zusage.\n\nNoch eine Anfrage senden? Die Spieler bekommen dann eine zweite Umfrage und eine zweite E-Mail.`;
      if (!window.confirm(text)) return;
    }

    const { data: eigene } = await supabase
      .from("mannschaften")
      .select("id, name, hierarchie_stufe")
      .eq("id", saison.mannschaft_id)
      .maybeSingle();

    // Alle tiefer eingestuften Mannschaften kommen infrage, nicht nur die direkt
    // darunter — aus der 3. darf genauso jemand in der 1. aushelfen.
    const { data: untere } = await supabase
      .from("mannschaften")
      .select("id, name, hierarchie_stufe")
      .gt("hierarchie_stufe", eigene?.hierarchie_stufe ?? 0)
      .order("hierarchie_stufe", { ascending: true });

    if (!untere || untere.length === 0) {
      return setFehler("Es gibt keine darunter liegende Mannschaft, die aushelfen könnte.");
    }

    const termin = effektivesSpielDatum(spiel);
    setAnfrageDialog({
      spiel,
      eigene,
      fehlend,
      termin,
      mannschaften: untere,
      maxTage: aushilfeMaxTage(termin),
      gegner: spiel.ist_heimspiel ? spiel.gastteam : spiel.heimteam,
      datumText: `${wochentagLang(termin)}, ${formatDatum(termin)}`,
      zeit: uhrzeit(termin),
    });
  }

  // Schritt 2: für jede gewählte Mannschaft eine eigene Umfrage anlegen.
  async function aushilfeAnfrageSenden({ mannschaftIds, tage }) {
    const info = anfrageDialog;
    if (!info) return;
    setAnfrageDialog(null);
    setAnfrageLadendId(info.spiel.id);

    const { spiel, eigene, fehlend, termin, gegner, datumText, zeit } = info;
    const frist = new Date(Date.now() + tage * 24 * 60 * 60 * 1000);
    const anzahlText = fehlend === 1 ? "wird noch 1 Spieler" : `werden noch ${fehlend} Spieler`;
    const gefragt = info.mannschaften.filter((m) => mannschaftIds.includes(m.id));

    try {
      const erfolge = [];
      const probleme = [];

      for (const ziel of gefragt) {
        const { data: neueUmfrage, error } = await supabase
          .from("umfragen")
          .insert({
            titel: `Aushilfe ${wochentagKurz(termin)}, ${formatDatum(termin)} gegen ${gegner} — ${eigene?.name ?? "Mannschaft"} braucht ${fehlend === 1 ? "1 Spieler" : `${fehlend} Spieler`}`,
            beschreibung: `Für das Spiel gegen ${gegner} am ${datumText}${zeit ? ` um ${zeit}` : ""} ${anzahlText} gebraucht (${spiel.ist_heimspiel ? "Heimspiel" : "Auswärtsspiel"}). Hast du an dem Tag Zeit auszuhelfen? Der Mannschaftsführer meldet sich, wenn du eingeplant wirst. (Die Umfrage endet automatisch am ${formatDatum(frist.toISOString())}.)`,
            optionen: ["Ja, ich kann aushelfen", "Nein, leider nicht"],
            mehrfachauswahl: false,
            erstellt_von: profil.id,
            mannschaft_id: ziel.id,
            art: "aushilfe",
            bezug_spiel_id: spiel.id,
            ziel_mannschaft_id: saison.mannschaft_id,
            endet_am: frist.toISOString(),
          })
          .select()
          .single();

        if (error || !neueUmfrage) {
          probleme.push(`${ziel.name}: ${error?.message ?? "Umfrage konnte nicht angelegt werden"}`);
          continue;
        }

        const { data: empfaenger, error: empfaengerFehler } = await supabase
          .from("profiles")
          .select("id")
          .eq("mannschaft_id", ziel.id);
        if (empfaengerFehler) {
          probleme.push(`${ziel.name}: Empfänger konnten nicht geladen werden (${empfaengerFehler.message})`);
          continue;
        }

        const empfaengerIds = await ohneAbwesende((empfaenger ?? []).map((e) => e.id), termin);
        if (empfaengerIds.length === 0) {
          probleme.push(`${ziel.name}: kein Spieler mit Zugang, niemand angefragt`);
          continue;
        }

        const { error: zieleFehler } = await supabase
          .from("umfrage_ziele")
          .insert(empfaengerIds.map((spieler_id) => ({ umfrage_id: neueUmfrage.id, spieler_id })));
        if (zieleFehler) {
          probleme.push(`${ziel.name}: Zuordnung fehlgeschlagen (${zieleFehler.message})`);
          continue;
        }

        supabase.functions.invoke("notify-neue-umfrage", {
          body: { umfrageId: neueUmfrage.id, titel: neueUmfrage.titel, beschreibung: neueUmfrage.beschreibung, empfaengerIds },
        }); // bewusst nicht awaited

        erfolge.push(`${ziel.name} (${empfaengerIds.length} Spieler)`);
      }

      await laden(); // wichtig: sonst zeigt der Knopf weiter "Aushilfe anfragen"
      setFehler(probleme.length > 0 ? probleme.join(" · ") : null);

      if (erfolge.length > 0) {
        window.alert(
          `Anfrage ist raus an: ${erfolge.join(", ")}.\n\n` +
          `Sobald jemand zusagt, bekommst du eine E-Mail und kannst ihn in den Umfragen einplanen.`
        );
      }
    } catch (f) {
      // Ohne diesen Fang blieb der Knopf bei einem unerwarteten Fehler auf "sende…" stehen
      setFehler(`Unerwarteter Fehler: ${f?.message ?? String(f)}`);
    } finally {
      setAnfrageLadendId(null);
    }
  }

  async function verlegungSpeichern(mitTermin) {
    setFehler(null);
    setVerlegungFehler(null);
    if (verlegungLadend) return; // doppeltes Tippen
    const spiel = verlegung.spiel;

    const neuerTermin = mitTermin && verlegung.datum ? new Date(verlegung.datum) : null;
    if (mitTermin && !neuerTermin) return setVerlegungFehler("Bitte einen neuen Termin angeben.");
    if (neuerTermin && isNaN(neuerTermin.getTime())) {
      return setVerlegungFehler("Der neue Termin ist ungültig — bitte Datum und Uhrzeit neu wählen.");
    }
    if (neuerTermin && !spiel.verlegt && Math.abs(neuerTermin.getTime() - new Date(spiel.datum).getTime()) < 60000) {
      return setVerlegungFehler("Der neue Termin ist derselbe wie der bisherige. Bitte ein anderes Datum oder eine andere Uhrzeit wählen.");
    }

    // Nichts passiert hier unbemerkt: Wer schon geantwortet hat, wird vorher gefragt
    const antworten = Object.values(meldungen[spiel.id] ?? {}).filter((st) => st === "ja" || st === "nein").length;
    if (antworten > 0 && !window.confirm(
      `${antworten === 1 ? "1 Rückmeldung" : `${antworten} Rückmeldungen`} (Kann / Kann nicht) für den bisherigen Termin ` +
      `${antworten === 1 ? "wird" : "werden"} zurückgesetzt, weil sie sich auf den alten Termin bezogen. ` +
      `Falls du die Verlegung zurücknimmst, werden sie wiederhergestellt.\n\nFortfahren?`
    )) return;

    setVerlegungLadend(true);
    try {
      const ergebnis = await spielVerlegenAusfuehren({
        spiel,
        neuerTermin,
        grund: verlegung.grund.trim() || null,
        tauschen: verlegung.tauschen,
        mannschaftId: saison.mannschaft_id,
        profil,
      });
      if (ergebnis.fehler) return setVerlegungFehler(ergebnis.fehler);

      const neuerIso = neuerTermin ? neuerTermin.toISOString() : null;
      setVerlegung(null);
      await laden(true);
      window.alert(
        (neuerIso
          ? `Spiel verlegt auf ${wochentagLang(neuerIso)}, ${formatDatum(neuerIso)}${uhrzeit(neuerIso) ? ` um ${uhrzeit(neuerIso)}` : ""}.\n\n` +
            "Die Rückmeldungen wurden zurückgesetzt. Deine Mannschaft bekommt eine E-Mail und trägt sich neu ein."
          : "Spiel als verlegt markiert. Die Spalte ist gesperrt, bis ein Ersatztermin feststeht. Die Rückmeldungen wurden zurückgesetzt.") +
        (ergebnis.tauschen ? `\n\nDas Spiel ist jetzt ein ${spiel.ist_heimspiel ? "Auswärtsspiel" : "Heimspiel"}.` : "") +
        (ergebnis.hinweise.length > 0 ? `\n\nHinweis: ${ergebnis.hinweise.join(" · ")}` : "")
      );
    } catch (e) {
      setVerlegungFehler(`Unerwarteter Fehler: ${e?.message ?? e}`);
    } finally {
      setVerlegungLadend(false);
    }
  }

  // Verlegung zurücknehmen: alter Termin, alter Spielort und die damaligen Rückmeldungen
  async function verlegungAufheben() {
    setVerlegungFehler(null);
    const spiel = verlegung.spiel;
    const hatSicherung = Array.isArray(spiel.verlegt_sicherung?.meldungen);
    if (!window.confirm(
      "Verlegung rückgängig machen?\n\n" +
      "Das Spiel gilt wieder am ursprünglichen Termin" +
      (hatSicherung
        ? ", und die damaligen Rückmeldungen werden wiederhergestellt. Rückmeldungen, die inzwischen für den Ersatztermin gegeben wurden, gehen dabei verloren."
        : ". Die damaligen Rückmeldungen lassen sich nicht wiederherstellen, weil für diese Verlegung keine Sicherung vorliegt.")
    )) return;

    // Wurde die Mannschaft über einen neuen Termin informiert, soll sie auch von der Rücknahme erfahren
    const mailSenden = Boolean(spiel.verlegt_auf) && window.confirm(
      "Soll deine Mannschaft per E-Mail erfahren, dass die Verlegung zurückgenommen wurde?\n\nOK = E-Mail senden, Abbrechen = keine E-Mail"
    );

    setVerlegungLadend(true);
    try {
      const ergebnis = await verlegungRueckgaengigAusfuehren({ spiel, mannschaftId: saison.mannschaft_id, mailSenden });
      if (ergebnis.fehler) return setVerlegungFehler(ergebnis.fehler);
      setVerlegung(null);
      await laden(true);
      window.alert(
        `Verlegung rückgängig gemacht. Das Spiel gilt wieder am ${wochentagLang(spiel.datum)}, ${formatDatum(spiel.datum)}` +
        `${uhrzeit(spiel.datum) ? ` um ${uhrzeit(spiel.datum)}` : ""}.` +
        (ergebnis.wiederhergestellt ? " Die damaligen Rückmeldungen sind wieder da." : "") +
        (ergebnis.hinweise.length > 0 ? `\n\nHinweis: ${ergebnis.hinweise.join(" · ")}` : "")
      );
    } catch (e) {
      setVerlegungFehler(`Unerwarteter Fehler: ${e?.message ?? e}`);
    } finally {
      setVerlegungLadend(false);
    }
  }

  /* ---- Verlegung ohne festen Termin: freie Termine vorschlagen und per Umfrage abstimmen lassen ---- */

  // Freie Termine holen. Die Edge Function liest den Spielplan der Liga und prüft, dass weder
  // wir noch der Gegner an dem Tag ein Spiel haben. Fällt sie aus, wird nur mit dem
  // Vereinsspielplan und dem Kalender gerechnet.
  async function vorschlaegeHolen(spiel, heimspiel) {
    setVerlegung((v) => v && { ...v, vorschlaegeLaedt: true, vorschlaege: null, gewaehlt: [], vorschlaegeHinweise: [] });
    let liste = [];
    let hinweise = [];
    try {
      const { data, error } = await supabase.functions.invoke("terminvorschlaege", { body: { spielId: spiel.id, heimspiel } });
      if (error || data?.error) throw new Error(await echteFehlermeldung(error, data));
      liste = data.vorschlaege ?? [];
      hinweise = data.hinweise ?? [];
    } catch (e) {
      const lokal = await verlegungsTermineFinden(spiel, saison.mannschaft_id);
      const p = (n) => String(n).padStart(2, "0");
      liste = lokal.map((d) => ({
        datum: tagesSchluessel(d),
        uhrzeit: `${p(d.getHours())}:${p(d.getMinutes())}`,
        hinweis: "",
      }));
      hinweise = [
        `Der Spielplan des Gegners konnte nicht geprüft werden (${e?.message ?? e}). Berücksichtigt wurden nur Spiele und Termine des Vereins.`,
      ];
    }
    setVerlegung((v) => v && { ...v, vorschlaege: liste, gewaehlt: [], vorschlaegeLaedt: false, vorschlaegeHinweise: hinweise });
  }

  function vorschlaegeStarten() {
    if (!verlegung) return;
    const spiel = verlegung.spiel;
    const heim = verlegung.tauschen && !spiel.ergebnis ? !spiel.ist_heimspiel : Boolean(spiel.ist_heimspiel);
    setVerlegungFehler(null);
    setVerlegung({ ...verlegung, schritt: "vorschlaege" });
    vorschlaegeHolen(spiel, heim);
  }

  // Heim/Auswärts umstellen; bei den Vorschlägen ändert das den maßgeblichen Spieltag und die Termine werden neu gesucht
  function spielortWaehlen(tauschen) {
    const spiel = verlegung.spiel;
    setVerlegung({ ...verlegung, tauschen });
    if (verlegung.schritt === "vorschlaege") {
      vorschlaegeHolen(spiel, tauschen && !spiel.ergebnis ? !spiel.ist_heimspiel : Boolean(spiel.ist_heimspiel));
    }
  }

  // Beim Öffnen: Ist die Hinrunde schon komplett gespielt, gleich die Rückrunde zeigen — einmalig, danach
  // entscheidet der Nutzer selbst.
  useEffect(() => {
    if (ladend || !saison || runde !== "Hinrunde" || rundeGeprueftFuer === saison.id) return;
    // Nur auswerten, wenn die geladenen Spiele wirklich zu dieser Saison und Runde gehören (nicht noch die der vorigen)
    if (spiele.length > 0 && (spiele[0].saison_id !== saison.id || spiele[0].runde !== "Hinrunde")) return;
    setRundeGeprueftFuer(saison.id);
    if (spiele.length > 0 && spiele.every((x) => spielVorbei(x))) setRunde("Rückrunde");
  }, [ladend, spiele, runde, saison?.id, rundeGeprueftFuer]);

  // Zum nächsten anstehenden Spiel springen. Tablet/PC: Die Tabelle scrollt so, dass seine Spalte gleich hinter
  // der Spielerspalte steht. Handy: Seine Karte rückt ins Bild. Gespielte Spiele bleiben links bzw. oben erreichbar.
  useEffect(() => {
    if (ladend || spiele.length === 0 || !saison) return;
    // Ein bestimmtes Spiel ist angefordert (Link aus einer Mail)? Dann springt der Effekt darunter dorthin.
    if (zielSpielId || zielVerlegungSpielId) return;
    // Noch die Spiele einer anderen Saison oder Runde (Umschalten läuft gerade)? Dann abwarten.
    if (spiele[0].saison_id !== saison.id || spiele[0].runde !== runde) return;
    const schluessel = `${saison.id}-${runde}`;
    if (gesprungenFuer === schluessel) return;
    zuSpielSpringen(spiele.find((x) => !spielVorbei(x)) ?? spiele[spiele.length - 1]);
    setGesprungenFuer(schluessel);
  }, [ladend, spiele, runde, zielSpielId, zielVerlegungSpielId]);

  function zuSpielSpringen(spiel) {
    const behaelter = tabellenBehaelter.current;
    if (behaelter && behaelter.offsetParent !== null) {
      const spalte = behaelter.querySelector(`[data-spiel="${spiel.id}"]`);
      const erste = behaelter.querySelector("thead th");
      if (spalte) behaelter.scrollLeft = Math.max(0, spalte.offsetLeft - (erste?.offsetWidth ?? 0));
    }
    const karte = document.getElementById(`spielkarte-${spiel.id}`);
    if (karte && karte.offsetParent !== null) karte.scrollIntoView({ block: "start" });
  }

  // Link aus einer Mail zu einem bestimmten Spiel: dorthin springen und das Spiel kurz hervorheben.
  // Liegt das Spiel in der anderen Runde, wird zuerst umgeschaltet.
  useEffect(() => {
    if (!zielSpielId || ladend || !saison) return;
    if (spiele.length > 0 && (spiele[0].saison_id !== saison.id || spiele[0].runde !== runde)) return;
    const treffer = spiele.find((x) => x.id === zielSpielId);
    if (treffer) {
      zuSpielSpringen(treffer);
      setGesprungenFuer(`${saison.id}-${runde}`);
      setHervorgehobenSpielId(treffer.id);
      setTimeout(() => setHervorgehobenSpielId(null), 6000);
      onZielSpielVerbraucht?.();
      return;
    }
    (async () => {
      const { data } = await supabase.from("verbands_spiele").select("runde").eq("id", zielSpielId).maybeSingle();
      if (data?.runde && data.runde !== runde) setRunde(data.runde);
      else onZielSpielVerbraucht?.(); // Spiel gibt es nicht (mehr)
    })();
  }, [zielSpielId, spiele, ladend, runde, saison?.id]);

  // Aus der Rückfrage "Soll das Spiel verlegt werden?": direkt zu den vorgeschlagenen Terminen
  function rueckfrageBearbeiten(spiel) {
    setFehler(null);
    setVerlegungFehler(null);
    setVerlegung({
      spiel,
      datum: lokalFuerEingabe(spiel.verlegt_auf ?? spiel.datum),
      grund: "Keine Aushilfe gefunden",
      tauschen: false,
      schritt: "vorschlaege",
      vorschlaege: null,
      gewaehlt: [],
      vorschlaegeLaedt: false,
      vorschlaegeHinweise: [],
    });
    vorschlaegeHolen(spiel, Boolean(spiel.ist_heimspiel));
  }

  // Vom Dashboard angesprungen: das Spiel kann in der anderen Runde liegen
  useEffect(() => {
    if (!zielVerlegungSpielId) return;
    const treffer = spiele.find((x) => x.id === zielVerlegungSpielId);
    if (treffer) {
      zuSpielSpringen(treffer);
      setGesprungenFuer(`${saison.id}-${runde}`);
      // Den Termin-Dialog öffnet nur, wer das Spiel auch verlegen darf; alle anderen sehen das Spiel
      if (darfPlanen) rueckfrageBearbeiten(treffer);
      onZielVerlegungVerbraucht?.();
      return;
    }
    (async () => {
      const { data } = await supabase.from("verbands_spiele").select("runde").eq("id", zielVerlegungSpielId).maybeSingle();
      if (data?.runde && data.runde !== runde) setRunde(data.runde);
      else if (!data) onZielVerlegungVerbraucht?.();
    })();
  }, [zielVerlegungSpielId, spiele]);

  // Eigenen Termin zur Auswahl ergänzen (zusätzlich zu den vorgeschlagenen)
  function eigenenTerminHinzufuegen() {
    setVerlegungFehler(null);
    const v = verlegung;
    if (!v?.eigenesDatum) return setVerlegungFehler("Bitte ein Datum für den eigenen Termin wählen.");
    const zeit = v.eigeneZeit || uhrzeit(v.spiel.datum) || "19:30";
    if (new Date(`${v.eigenesDatum}T${zeit}:00`) < new Date()) return setVerlegungFehler("Dieser Termin liegt in der Vergangenheit.");
    const schon = v.gewaehlt.includes(v.eigenesDatum);
    if (!schon && v.gewaehlt.length >= VERLEGUNG_MAX_VORSCHLAEGE) {
      return setVerlegungFehler(`Es sind schon ${VERLEGUNG_MAX_VORSCHLAEGE} Termine ausgewählt. Nimm erst einen heraus.`);
    }
    setVerlegung((x) => ({
      ...x,
      vorschlaege: [
        ...(x.vorschlaege ?? []).filter((p) => p.datum !== x.eigenesDatum),
        { datum: x.eigenesDatum, uhrzeit: zeit, hinweis: "Eigener Termin", eigen: true },
      ].sort((a, b) => a.datum.localeCompare(b.datum)),
      gewaehlt: [...new Set([...x.gewaehlt, x.eigenesDatum])],
      eigenesDatum: "",
    }));
  }

  function vorschlagUmschalten(datum) {
    setVerlegung((v) => {
      const schon = v.gewaehlt.includes(datum);
      if (!schon && v.gewaehlt.length >= VERLEGUNG_MAX_VORSCHLAEGE) return v;
      return { ...v, gewaehlt: schon ? v.gewaehlt.filter((x) => x !== datum) : [...v.gewaehlt, datum] };
    });
  }

  async function terminUmfrageSenden() {
    setVerlegungFehler(null);
    if (verlegungLadend) return;
    const v = verlegung;
    const spiel = v.spiel;
    const gewaehlt = (v.vorschlaege ?? []).filter((x) => v.gewaehlt.includes(x.datum)).sort((a, b) => a.datum.localeCompare(b.datum));
    if (gewaehlt.length === 0) return setVerlegungFehler("Bitte mindestens einen Termin ankreuzen.");

    setVerlegungLadend(true);
    try {
      const { data: laufende } = await supabase
        .from("umfragen")
        .select("id")
        .eq("art", "verlegung")
        .eq("bezug_spiel_id", spiel.id)
        .limit(1);
      if (laufende && laufende.length > 0 && !window.confirm("Für dieses Spiel gibt es schon eine Terminumfrage. Trotzdem eine neue senden?")) return;

      const wirdHeim = v.tauschen && !spiel.ergebnis ? !spiel.ist_heimspiel : Boolean(spiel.ist_heimspiel);
      const gegner = spiel.ist_heimspiel ? spiel.gastteam : spiel.heimteam;
      const optionen = [
        ...gewaehlt.map((x) => {
          const iso = new Date(`${x.datum}T${x.uhrzeit || "19:30"}:00`).toISOString();
          return `${wochentagKurz(iso)}, ${formatDatum(iso)}, ${x.uhrzeit || "19:30"} Uhr`;
        }),
        "Keiner der Termine passt mir",
      ];

      // Laufzeit: 3 Tage, aber nie über den ursprünglichen Spieltag hinaus
      const frist = new Date();
      frist.setDate(frist.getDate() + 3);
      const spaetestens = new Date(new Date(spiel.datum).getTime() - 24 * 60 * 60 * 1000);
      const endetAm = new Date(Math.max(Date.now() + 24 * 60 * 60 * 1000, Math.min(frist.getTime(), spaetestens.getTime())));

      const { data: umfrage, error } = await supabase
        .from("umfragen")
        .insert({
          titel: `Terminabfrage Spielverlegung: ${gegner} (bisher ${formatDatum(spiel.datum)})`,
          beschreibung:
            `Das Spiel gegen ${gegner} am ${wochentagLang(spiel.datum)}, ${formatDatum(spiel.datum)}` +
            `${uhrzeit(spiel.datum) ? ` um ${uhrzeit(spiel.datum)}` : ""} muss verlegt werden. Ein neuer Termin steht noch nicht fest. ` +
            `Das Spiel findet dann als ${wirdHeim ? "Heimspiel" : "Auswärtsspiel"} statt. ` +
            `Bitte kreuze alle Termine an, an denen du kannst (Mehrfachauswahl möglich). Der Mannschaftsführer legt danach den Termin fest und sagt euch Bescheid.`,
          optionen,
          mehrfachauswahl: true,
          erstellt_von: profil.id,
          mannschaft_id: saison.mannschaft_id,
          art: "verlegung",
          bezug_spiel_id: spiel.id,
          ziel_mannschaft_id: saison.mannschaft_id,
          eskalation_erledigt: true,
          endet_am: endetAm.toISOString(),
        })
        .select()
        .single();
      if (error || !umfrage) return setVerlegungFehler(error?.message ?? "Die Umfrage konnte nicht angelegt werden.");

      // Wer an ALLEN zur Wahl stehenden Terminen krank gemeldet ist, kann nicht spielen und wird nicht gefragt
      // (weder in der App noch per Mail).
      const [{ data: team }, { data: krankMeldungen }] = await Promise.all([
        supabase.from("profiles").select("id, vorname, nachname").eq("mannschaft_id", saison.mannschaft_id),
        supabase.from("abwesenheiten").select("spieler_id, von, bis").eq("grund", "krank"),
      ]);
      const tage = gewaehlt.map((x) => x.datum);
      const krankDurchgehend = (id) =>
        tage.length > 0 && tage.every((t) => (krankMeldungen ?? []).some((a) => a.spieler_id === id && a.von <= t && a.bis >= t));
      const nichtAngefragt = (team ?? []).filter((p) => krankDurchgehend(p.id));
      const empfaengerIds = (team ?? []).filter((p) => !krankDurchgehend(p.id)).map((p) => p.id);
      if (empfaengerIds.length > 0) {
        await supabase.from("umfrage_ziele").insert(empfaengerIds.map((spieler_id) => ({ umfrage_id: umfrage.id, spieler_id })));
        supabase.functions.invoke("notify-neue-umfrage", {
          body: { umfrageId: umfrage.id, titel: umfrage.titel, beschreibung: umfrage.beschreibung, empfaengerIds },
        }); // bewusst nicht awaited
      }
      // Eine offene Rückfrage zu diesem Spiel ist damit beantwortet
      await supabase.from("umfragen").update({ verlegung_rueckfrage: "gestartet" }).eq("bezug_spiel_id", spiel.id).eq("art", "aushilfe").eq("verlegung_rueckfrage", "offen");

      setVerlegung(null);
      window.alert(
        `Die Terminabfrage ist raus an ${empfaengerIds.length} Spieler (bis ${formatDatum(endetAm.toISOString())}).\n\n` +
        (nichtAngefragt.length > 0
          ? `Nicht angefragt, weil in dieser Zeit krank gemeldet: ${nichtAngefragt.map((p) => `${p.vorname} ${p.nachname}`).join(", ")}.\n\n`
          : "") +
        `Das Spiel bleibt bis dahin unverändert. Unter „Umfragen“ siehst du die Antworten und kannst dort „Diesen Termin ansetzen“ wählen — ` +
        `dann wird das Spiel verlegt und die Mannschaft per E-Mail informiert.`
      );
    } catch (e) {
      setVerlegungFehler(`Unerwarteter Fehler: ${e?.message ?? e}`);
    } finally {
      setVerlegungLadend(false);
    }
  }

  // still = true: Daten im Hintergrund neu holen, ohne Ladebildschirm. Sonst würde
  // ein offenes Fenster (z. B. die Aufstellung) geschlossen und neu aufgebaut.
  async function laden(still = false) {
    if (!still) setLadend(true);
    const spielerQuery = saison.mannschaft_id
      ? supabase.from("profiles").select("*").eq("mannschaft_id", saison.mannschaft_id).order("nachname")
      : supabase.from("profiles").select("*").order("nachname");
    const [{ data: spieleDaten }, { data: spielerDaten }, { data: meldungenDaten }, { data: abwesenheitsDaten }] = await Promise.all([
      supabase.from("verbands_spiele").select("*").eq("saison_id", saison.id).eq("runde", runde).order("datum"),
      spielerQuery,
      supabase.from("spielerplanung_meldungen").select("*").eq("saison_id", saison.id),
      supabase.from("abwesenheiten").select("spieler_id, von, bis, grund, notiz"),
    ]);
    setSpiele(nachTermin(spieleDaten));
    setSpieler(spielerDaten ?? []);
    const map = {};
    (spieleDaten ?? []).forEach((s) => { map[s.id] = {}; (spielerDaten ?? []).forEach((sp) => { map[s.id][sp.id] = "offen"; }); });
    // Eingeplante Aushilfen anderer Mannschaften zu diesen Spielen
    const spielIds = (spieleDaten ?? []).map((sp) => sp.id);
    let aushilfenListe = [];
    // Aushilfen, die sich krank gemeldet haben: Sie stehen nicht mehr in spiel_aushilfen
    // (zählen also nirgends mehr mit), sondern als Meldung "krank" am fremden Spiel.
    const eigeneIds = new Set((spielerDaten ?? []).map((sp) => sp.id));
    const krankeFremde = (meldungenDaten ?? []).filter(
      (m) => m.status === "krank" && !eigeneIds.has(m.spieler_id) && spielIds.includes(m.spiel_id)
    );
    let krankeAushilfenListe = [];
    if (spielIds.length > 0) {
      const { data: aushilfenDaten } = await supabase
        .from("spiel_aushilfen")
        .select("spiel_id, spieler_id")
        .in("spiel_id", spielIds);
      const helferIds = [...new Set([...(aushilfenDaten ?? []), ...krankeFremde].map((a) => a.spieler_id))];
      if (helferIds.length > 0) {
        const { data: helfer } = await supabase
          .from("profiles")
          .select("id, vorname, nachname, avatar_url, mannschaft_id, passnummer")
          .in("id", helferIds);
        const { data: teams } = await supabase.from("mannschaften").select("id, name");
        aushilfenListe = (aushilfenDaten ?? []).map((a) => {
          const person = (helfer ?? []).find((h) => h.id === a.spieler_id);
          return {
            ...a,
            person,
            mannschaftName: (teams ?? []).find((t) => t.id === person?.mannschaft_id)?.name ?? "andere Mannschaft",
          };
        });
        krankeAushilfenListe = krankeFremde.map((m) => {
          const person = (helfer ?? []).find((h) => h.id === m.spieler_id);
          return {
            spiel_id: m.spiel_id,
            spieler_id: m.spieler_id,
            person,
            mannschaftName: (teams ?? []).find((t) => t.id === person?.mannschaft_id)?.name ?? "andere Mannschaft",
          };
        });
      }
    }
    setAushilfen(aushilfenListe);
    setKrankeAushilfen(krankeAushilfenListe);

    // Bereits gestellte Aushilfe-Anfragen samt Zusagen — damit sichtbar wird,
    // ob schon gefragt wurde und was dabei herauskam
    if (spielIds.length > 0) {
      const { data: anfragenDaten } = await supabase
        .from("umfragen")
        .select("id, titel, erstellt_am, erstellt_von, aktiv, bezug_spiel_id, mannschaft_id, optionen")
        .eq("art", "aushilfe")
        .in("bezug_spiel_id", spielIds);

      // Wer hat angefragt? Namen der Ersteller nachladen.
      const ersteller = [...new Set((anfragenDaten ?? []).map((u) => u.erstellt_von).filter(Boolean))];
      let erstellerNamen = {};
      if (ersteller.length > 0) {
        const { data: erstellerProfile } = await supabase
          .from("profiles")
          .select("id, vorname, nachname")
          .in("id", ersteller);
        erstellerNamen = Object.fromEntries(
          (erstellerProfile ?? []).map((p) => [p.id, `${p.vorname ?? ""} ${p.nachname ?? ""}`.trim()])
        );
      }

      const anfrageIds = (anfragenDaten ?? []).map((u) => u.id);
      let antworten = [];
      if (anfrageIds.length > 0) {
        const { data: antwortenDaten } = await supabase
          .from("umfrage_antworten")
          .select("umfrage_id, spieler_id, ausgewaehlte_optionen")
          .in("umfrage_id", anfrageIds);
        antworten = antwortenDaten ?? [];
      }
      setAnfragen((anfragenDaten ?? []).map((u) => ({
        ...u,
        erstelltVonName: erstellerNamen[u.erstellt_von] ?? null,
        zusagen: antworten.filter((a) => a.umfrage_id === u.id && istZusage(a, u)).length,
        antwortenGesamt: antworten.filter((a) => a.umfrage_id === u.id).length,
      })));
    }

    // Fertige Aufstellungen und die offizielle Mannschaftsmeldung des Verbands
    if (spielIds.length > 0) {
      const { data: aufstellungsDaten } = await supabase
        .from("spiel_aufstellungen")
        .select("*")
        .in("spiel_id", spielIds);
      setAufstellungen(Object.fromEntries((aufstellungsDaten ?? []).map((a) => [a.spiel_id, a])));
    }
    const { data: info } = await supabase
      .from("mannschaft_info")
      .select("spieler")
      .eq("saison_id", saison.id)
      .maybeSingle();
    setMeldung(info?.spieler ?? []);

    const herkunft = {};
    const zeiten = {};
    (meldungenDaten ?? []).forEach((m) => {
      if (map[m.spiel_id]) map[m.spiel_id][m.spieler_id] = m.status;
      if (m.aktualisiert_am) zeiten[`${m.spiel_id}:${m.spieler_id}`] = m.aktualisiert_am;
      if (m.gesetzt_von) {
        const person = (spielerDaten ?? []).find((sp) => sp.id === m.gesetzt_von);
        herkunft[`${m.spiel_id}:${m.spieler_id}`] = { id: m.gesetzt_von, vorname: person?.vorname ?? "Mannschaftsführung" };
      }
    });
    setMeldungen(map);
    setGesetztVon(herkunft);
    setGemeldetAm(zeiten);
    setAbwesenheiten(abwesenheitsDaten ?? []);

    if (saison.mannschaft_id) {
      const { data: mannschaft } = await supabase.from("mannschaften").select("benoetigte_spieler, hierarchie_stufe").eq("id", saison.mannschaft_id).single();
      setBenoetigteSpieler(mannschaft?.benoetigte_spieler ?? 4);

      // Terminüberschneidungen mit direkten Nachbar-Mannschaften prüfen (1.↔2., 2.↔3. usw.) —
      // wichtig, weil Mannschaften bei Spielermangel oft bei der Nachbar-Mannschaft aushelfen.
      if (mannschaft?.hierarchie_stufe != null) {
        const { data: alleMannschaften } = await supabase.from("mannschaften").select("id, name, hierarchie_stufe");

        // Aus der untersten Mannschaft kann niemand mehr nachrücken — dort wird
        // die Anfrage-Möglichkeit gar nicht erst angeboten.
        setAushilfeMannschaften(
          (alleMannschaften ?? [])
            .filter((m) => (m.hierarchie_stufe ?? 0) > mannschaft.hierarchie_stufe)
            .sort((a, b) => (a.hierarchie_stufe ?? 0) - (b.hierarchie_stufe ?? 0))
        );

        const nachbarn = (alleMannschaften ?? []).filter(
          (m) => m.hierarchie_stufe != null && Math.abs(m.hierarchie_stufe - mannschaft.hierarchie_stufe) === 1
        );

        const eintraege = {};
        for (const nachbar of nachbarn) {
          const { data: nachbarSaison } = await supabase.from("saisons").select("id").eq("mannschaft_id", nachbar.id).eq("aktiv", true).maybeSingle();
          if (!nachbarSaison) continue;
          const { data: nachbarSpiele } = await supabase
            .from("verbands_spiele")
            .select("datum, heimteam, gastteam, ist_heimspiel")
            .eq("saison_id", nachbarSaison.id)
            .eq("runde", runde);
          (nachbarSpiele ?? []).forEach((s) => {
            if (!s.datum) return;
            const tag = s.datum.slice(0, 10);
            if (!eintraege[tag]) eintraege[tag] = [];
            eintraege[tag].push({
              mannschaftName: nachbar.name,
              gegner: s.ist_heimspiel ? s.gastteam : s.heimteam,
              istHeimspiel: s.ist_heimspiel,
            });
          });
        }
        setUeberschneidungen(eintraege);
      } else {
        setUeberschneidungen({});
      }
    }

    setLadend(false);
  }

  useEffect(() => { setStatus(null); if (saison) laden(); }, [saison, runde]);

  async function aktualisieren() {
    setFehler(null);
    setStatus(null);
    setAktualisiertLadend(true);
    const { data, error } = await supabase.functions.invoke("fetch-spielplan", { body: { saisonId: saison.id, runde } });
    setAktualisiertLadend(false);
    if (error || data?.error) {
      setFehler(await echteFehlermeldung(error, data));
      return;
    }
    setStatus(abrufStatus(data));

    // Rückmeldung, was der Abgleich verändert hat — sonst sieht man nicht, ob etwas passiert ist
    const zeilen = [];
    if (data?.verbandVerlegt > 0) {
      zeilen.push(`${data.verbandVerlegt === 1 ? "1 Spiel" : `${data.verbandVerlegt} Spiele`} vom Verband als verlegt gekennzeichnet`);
    }
    if (data?.alteEintraegeBereinigt > 0) {
      zeilen.push(`${data.alteEintraegeBereinigt === 1 ? "1 überholter Eintrag" : `${data.alteEintraegeBereinigt} überholte Einträge`} bereinigt`);
    }

    if (zeilen.length > 0) {
      window.alert(`Spielplan aktualisiert.\n\n• ${zeilen.join("\n• ")}`);
    } else if (!data?.version && profil.ist_admin) {
      // Eine ältere Version der Function liefert keine Angaben — nur für Admins ein Hinweis
      window.alert("Spielplan aktualisiert.\n\nHinweis: Die Supabase-Function „fetch-spielplan“ ist noch nicht auf dem neuesten Stand. Verlegungen und Tausch vom Verband werden erst mit der neuen Version übernommen.");
    }
    laden();
  }

  async function toggle(spielId, spielerId) {
    const fremdeZeile = spielerId !== profil.id;
    // Für andere Spieler darf nur die Mannschaftsführung eintragen, und auch nur
    // bei aufgehobenem Schreibschutz — sonst passiert das versehentlich beim Scrollen.
    if (fremdeZeile && !(darfPlanen && schreibschutzAus)) return;

    // "krank" setzt die Krankmeldung automatisch. Ein Tippen danach heißt: wieder fit, ich kann.
    const order = { offen: "ja", ja: "nein", nein: "offen", krank: "ja" };
    const neuerStatus = order[meldungen[spielId]?.[spielerId] ?? "offen"];

    const aktualisierteMeldungenFuerSpiel = { ...meldungen[spielId], [spielerId]: neuerStatus };
    setMeldungen((prev) => ({ ...prev, [spielId]: aktualisierteMeldungenFuerSpiel }));
    setGesetztVon((prev) => ({
      ...prev,
      [`${spielId}:${spielerId}`]: fremdeZeile ? { id: profil.id, vorname: profil.vorname } : null,
    }));
    setGemeldetAm((prev) => ({ ...prev, [`${spielId}:${spielerId}`]: new Date().toISOString() }));

    await supabase.from("spielerplanung_meldungen").upsert(
      {
        saison_id: saison.id,
        spiel_id: spielId,
        spieler_id: spielerId,
        status: neuerStatus,
        aktualisiert_am: new Date().toISOString(),
        // Nachvollziehbar halten, wer eine fremde Rückmeldung gesetzt hat
        gesetzt_von: fremdeZeile ? profil.id : null,
      },
      { onConflict: "spiel_id,spieler_id" }
    );

    if (fremdeZeile) schreibschutzZeitVerlaengern();

    // Eingeplante Aushilfen zählen als verfügbare Spieler — sonst geht die
    // Warn-E-Mail raus, obwohl der Ersatz schon feststeht.
    const jaIdsFuerSpiel = Object.entries(aktualisierteMeldungenFuerSpiel)
      .filter(([, v]) => v === "ja")
      .map(([id]) => id);
    const helferIdsFuerSpiel = aushilfen.filter((a) => a.spiel_id === spielId).map((a) => a.spieler_id);
    const jaAnzahl = new Set([...jaIdsFuerSpiel, ...helferIdsFuerSpiel]).size;
    if (neuerStatus === "nein" || jaAnzahl < benoetigteSpieler) {
      const spielerName = spieler.find((s) => s.id === spielerId);
      supabase.functions.invoke("notify-spielplan-warnung", {
        body: {
          spielId,
          spielerName: spielerName ? `${spielerName.vorname} ${spielerName.nachname}` : null,
          neuerStatus,
          anzahlJa: jaAnzahl,
          geaendertAm: new Date().toISOString(),
        },
      }); // bewusst nicht awaited – E-Mail-Versand soll die Oberfläche nicht blockieren
    }
  }

  // Zustand der Aushilfe-Anfrage für ein Spiel: nicht gefragt, läuft, oder erledigt
  function AushilfeStatus({ spiel, klein = false }) {
    const anfrage = anfragen.find((a) => a.bezug_spiel_id === spiel.id);
    const eingeplant = aushilfen.filter((a) => a.spiel_id === spiel.id).length;
    const groesse = klein ? "text-[10px]" : "text-xs";

    if (!anfrage) {
      if (!darfPlanen) return null;
      // Ohne tiefer eingestufte Mannschaft gibt es niemanden zu fragen
      if (aushilfeMannschaften.length === 0) return null;
      return (
        <button
          onClick={() => aushilfeAnfragen(spiel)}
          disabled={Boolean(anfrageLadendId)}
          className={`${groesse} underline font-semibold`}
          style={{ color: COLORS.petrol }}
        >
          {anfrageLadendId === spiel.id ? "sende…" : "Aushilfe anfragen"}
        </button>
      );
    }

    const gestellt = new Date(anfrage.erstellt_am).toLocaleString("de-DE", {
      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
    });

    return (
      <span className={`${groesse} text-right`}>
        {eingeplant > 0 ? (
          <span className="font-semibold" style={{ color: COLORS.petrol }}>
            ✓ {eingeplant === 1 ? "1 Aushilfe eingeplant" : `${eingeplant} Aushilfen eingeplant`}
          </span>
        ) : anfrage.zusagen > 0 ? (
          <button
            onClick={() => onOeffneUmfragen?.(anfrage.id)}
            className="font-semibold underline"
            style={{ color: COLORS.orangeDeep }}
          >
            {anfrage.zusagen === 1 ? "1 Zusage" : `${anfrage.zusagen} Zusagen`} — jetzt einplanen
          </button>
        ) : (
          <span className="text-gray-400">
            {anfrage.antwortenGesamt > 0 ? "bisher nur Absagen" : "noch keine Rückmeldung"}
          </span>
        )}
        <span className="block text-gray-400" style={{ fontSize: "10px" }}>
          {anfrage.titel?.startsWith("Krankmeldung")
            ? `automatisch nach Krankmeldung angefragt am ${gestellt} Uhr`
            : anfrage.erstelltVonName
            ? `angefragt von ${anfrage.erstelltVonName} am ${gestellt} Uhr`
            : `angefragt am ${gestellt} Uhr`}
        </span>
        {darfPlanen && eingeplant === 0 && (
          <button
            onClick={() => aushilfeAnfragen(spiel)}
            disabled={Boolean(anfrageLadendId)}
            className="underline text-gray-400"
            style={{ fontSize: "10px" }}
          >
            {anfrageLadendId === spiel.id ? "sende…" : "erneut anfragen"}
          </button>
        )}
      </span>
    );
  }

  // Wer steht für dieses Spiel zur Verfügung? Zusagen plus eingeplante Aushilfen
  function kandidatenFuer(spielId) {
    const eigene = spieler
      .filter((sp) => (meldungen[spielId]?.[sp.id] ?? "offen") === "ja")
      .map((sp) => ({ ...sp, istAushilfe: false, offiziell: offiziellePosition(sp, meldung) }));
    const helfer = aushilfen
      .filter((a) => a.spiel_id === spielId && a.person)
      .map((a) => ({ ...a.person, istAushilfe: true, offiziell: null }));
    return [...eigene, ...helfer];
  }

  // Wie viele Spieler stehen für ein Spiel bereit? Eigene Zusagen PLUS bereits
  // eingeplante Aushilfen. Ohne die Aushilfen meldet die Ampel weiterhin
  // "es fehlt jemand", obwohl der Ersatz längst feststeht.
  // Über ein Set, damit ein Helfer, der zusätzlich eine eigene Meldung hat,
  // nicht doppelt gezählt wird.
  function countJa(spielId) {
    const jaIds = Object.entries(meldungen[spielId] ?? {})
      .filter(([, v]) => v === "ja")
      .map(([spielerId]) => spielerId);
    const helferIds = aushilfen.filter((a) => a.spiel_id === spielId).map((a) => a.spieler_id);
    return new Set([...jaIds, ...helferIds]).size;
  }

  // Nur die eingeplanten Aushilfen — für den Hinweis "davon 1 Aushilfe"
  function countAushilfen(spielId) {
    return new Set(aushilfen.filter((a) => a.spiel_id === spielId).map((a) => a.spieler_id)).size;
  }

  if (ladend) return <Leerzustand text="Lade Spielerplanung…" />;

  // Auswahl Heim/Auswärts — gilt für beide Wege (Termin steht / Termine vorschlagen)
  const spielortAuswahl = verlegung && !verlegung.spiel.ergebnis && (
    <div className="mb-3">
      <label className="block text-xs text-gray-500 mb-1">
        Spielort — {verlegung.spiel.ist_heimspiel ? "bisher Heimspiel" : "bisher Auswärtsspiel"} gegen{" "}
        {verlegung.spiel.ist_heimspiel ? verlegung.spiel.gastteam : verlegung.spiel.heimteam}
      </label>
      <div className="flex flex-wrap gap-2">
        {[
          [false, verlegung.spiel.ist_heimspiel ? "Bleibt Heimspiel" : "Bleibt Auswärtsspiel"],
          [true, verlegung.spiel.ist_heimspiel ? "Wird Auswärtsspiel" : "Wird Heimspiel"],
        ].map(([wert, text]) => {
          const gewaehlt = Boolean(verlegung.tauschen) === wert;
          return (
            <button
              key={text}
              type="button"
              onClick={() => spielortWaehlen(wert)}
              disabled={verlegungLadend}
              className="px-3 py-1.5 rounded-md text-sm border font-semibold"
              style={gewaehlt
                ? { background: COLORS.konflikt, color: "white", borderColor: COLORS.konflikt }
                : { background: "white", color: "#555" }}
            >
              {text}
            </button>
          );
        })}
      </div>
      {verlegung.tauschen && (
        <p className="text-[11px] mt-1" style={{ color: COLORS.konflikt }}>
          Heim- und Gastteam werden getauscht, die Anschrift der Halle wird angepasst. Dem Verband musst du den Wechsel weiterhin selbst melden.
        </p>
      )}
    </div>
  );

  const verlegungFormular = verlegung && (
    <div className="p-4 border-b sm:border-b rounded-lg sm:rounded-none border sm:border-x-0 sm:border-t-0 mb-3 sm:mb-0" style={{ background: COLORS.paper }}>
      <div className="flex items-center gap-2 mb-2">
        <CalendarClock size={16} style={{ color: COLORS.konflikt }} />
        <p className="font-semibold text-sm" style={{ color: COLORS.anthracite }}>
          Spiel verlegen: {verlegung.spiel.ist_heimspiel ? verlegung.spiel.gastteam : verlegung.spiel.heimteam}
        </p>
      </div>
      <p className="text-xs text-gray-500 mb-3">
        Ursprünglich am {wochentagLang(verlegung.spiel.datum)}, {formatDatum(verlegung.spiel.datum)}
        {uhrzeit(verlegung.spiel.datum) ? ` um ${uhrzeit(verlegung.spiel.datum)}` : ""}.
        {verlegung.spiel.verlegt && verlegung.spiel.verlegt_auf
          ? ` Bisher verlegt auf ${wochentagLang(verlegung.spiel.verlegt_auf)}, ${formatDatum(verlegung.spiel.verlegt_auf)}${uhrzeit(verlegung.spiel.verlegt_auf) ? ` um ${uhrzeit(verlegung.spiel.verlegt_auf)}` : ""}.`
          : ""}
      </p>

      {/* Schritt 1: Gibt es schon einen Termin? */}
      {verlegung.schritt === "frage" && (
        <div>
          <p className="text-sm font-semibold mb-2" style={{ color: COLORS.anthracite }}>Gibt es schon einen Termin für die Verlegung?</p>
          <div className="flex flex-wrap gap-2 mb-2">
            <button
              onClick={() => setVerlegung({ ...verlegung, schritt: "termin" })}
              className="px-4 py-2 rounded-md text-white text-sm font-semibold"
              style={{ background: COLORS.orange }}
            >
              Ja, der Termin steht
            </button>
            <button
              onClick={vorschlaegeStarten}
              className="px-4 py-2 rounded-md text-sm font-semibold border"
              style={{ borderColor: COLORS.konflikt, color: COLORS.konflikt }}
            >
              Nein, noch nicht
            </button>
            <button onClick={() => setVerlegung(null)} className="px-4 py-2 rounded-md text-sm border">
              Abbrechen
            </button>
          </div>
          <p className="text-[11px] text-gray-400">
            Ja: Du trägst den Termin ein, deine Mannschaft bekommt eine E-Mail und trägt sich neu ein. Nein: Die App schlägt freie
            Termine vor und schickt sie als Umfrage an deine Mannschaft — das Spiel bleibt bis zur Entscheidung unverändert.
          </p>
        </div>
      )}

      {/* Schritt 2a: Termin steht */}
      {verlegung.schritt === "termin" && (
        <div>
          <div className="grid sm:grid-cols-2 gap-3 mb-3">
            <div className="min-w-0">
              <label className="block text-xs text-gray-500 mb-1">Neuer Termin</label>
              <input
                type="datetime-local"
                value={verlegung.datum}
                onChange={(e) => { setVerlegungFehler(null); setVerlegung({ ...verlegung, datum: e.target.value }); }}
                style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }}
                className="w-full border rounded-md px-3 py-2 text-sm"
              />
              <p className="text-[11px] mt-1" style={{ color: verlegung.datum ? COLORS.petrol : "#999" }}>
                {verlegung.datum && !isNaN(new Date(verlegung.datum).getTime())
                  ? `→ ${wochentagLang(new Date(verlegung.datum).toISOString())}, ${formatDatum(new Date(verlegung.datum).toISOString())}${uhrzeit(new Date(verlegung.datum).toISOString()) ? ` um ${uhrzeit(new Date(verlegung.datum).toISOString())}` : ""}`
                  : "Noch kein Termin gewählt"}
              </p>
            </div>
            <div className="min-w-0">
              <label className="block text-xs text-gray-500 mb-1">Grund (optional)</label>
              <input
                value={verlegung.grund}
                onChange={(e) => setVerlegung({ ...verlegung, grund: e.target.value })}
                placeholder="z. B. zu wenige Spieler"
                className="w-full border rounded-md px-3 py-2 text-sm"
              />
            </div>
          </div>
          <p className="text-[11px] text-gray-400 mb-3 flex items-start gap-1">
            <Mail size={11} className="mt-0.5 shrink-0" />
            <span>Sobald du den Termin ansetzt, bekommt deine Mannschaft eine E-Mail: Das Spiel wurde verlegt, bitte alle tragen sich neu ein. Die bisherigen Rückmeldungen werden zurückgesetzt.</span>
          </p>
          {spielortAuswahl}
          {vomVerbandVerlegt(verlegung.spiel) && (
            <p className="text-[11px] mb-3" style={{ color: COLORS.konflikt }}>
              Dieses Spiel hat der Verband (TischtennisLive) verlegt. Beim nächsten Abgleich übernimmt die App dessen Termin wieder,
              deshalb gibt es hier kein „Rückgängig“. Eine Änderung musst du beim Verband veranlassen.
            </p>
          )}
          {verlegungFehler && (
            <p className="text-xs font-semibold mb-3 p-2 rounded-md" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
              {verlegungFehler}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => verlegungSpeichern(true)}
              disabled={verlegungLadend}
              className="px-4 py-2 rounded-md text-white text-sm font-semibold"
              style={{ background: COLORS.orange, opacity: verlegungLadend ? 0.6 : 1 }}
            >
              {verlegungLadend ? "Wird gespeichert…" : "Neuen Termin ansetzen"}
            </button>
            <button
              onClick={() => verlegungSpeichern(false)}
              disabled={verlegungLadend}
              className="px-4 py-2 rounded-md text-sm font-semibold border"
              style={{ borderColor: COLORS.konflikt, color: COLORS.konflikt }}
            >
              Nur als verlegt markieren
            </button>
            {verlegung.spiel.verlegt && !vomVerbandVerlegt(verlegung.spiel) && (
              <button
                onClick={verlegungAufheben}
                disabled={verlegungLadend}
                className="px-4 py-2 rounded-md text-sm font-semibold border"
                style={{ borderColor: COLORS.petrol, color: COLORS.petrol }}
              >
                Verlegung rückgängig machen
              </button>
            )}
            {!verlegung.spiel.verlegt && (
              <button onClick={() => setVerlegung({ ...verlegung, schritt: "frage" })} disabled={verlegungLadend} className="px-4 py-2 rounded-md text-sm border">
                Zurück
              </button>
            )}
            <button onClick={() => setVerlegung(null)} disabled={verlegungLadend} className="px-4 py-2 rounded-md text-sm border">
              Abbrechen
            </button>
          </div>
          <p className="text-[11px] text-gray-400 mt-2">
            „Nur als verlegt markieren“ sperrt die Spalte, bis ein Ersatztermin feststeht — ohne E-Mail. „Verlegung rückgängig machen“ stellt Termin, Spielort und die damaligen Rückmeldungen wieder her.
          </p>
        </div>
      )}

      {/* Schritt 2b: noch kein Termin — freie Termine vorschlagen */}
      {verlegung.schritt === "vorschlaege" && (
        <div>
          {spielortAuswahl}
          <p className="text-sm font-semibold mb-1" style={{ color: COLORS.anthracite }}>Mögliche Termine</p>
          <p className="text-[11px] text-gray-500 mb-2">
            An diesen Tagen hat weder deine Mannschaft noch der Gegner ein Spiel, und es ist ein Spieltag einer der beiden Mannschaften.
            Kreuze an, welche Termine deine Mannschaft zur Auswahl bekommen soll (höchstens {VERLEGUNG_MAX_VORSCHLAEGE}) — oder ergänze unten einen eigenen.
            Es geht erst etwas an die Mannschaft raus, wenn du „Terminabfrage senden“ wählst.
          </p>

          {verlegung.vorschlaegeLaedt ? (
            <p className="text-sm text-gray-500 flex items-center gap-2 mb-3">
              <Loader2 size={14} className="animate-spin" /> Freie Termine werden gesucht…
            </p>
          ) : (
            <div className="space-y-1.5 mb-3">
              {(verlegung.vorschlaege ?? []).length === 0 && (
                <p className="text-sm text-gray-500">
                  Es wurden keine freien Termine gefunden. Ergänze unten einen eigenen Termin oder sprich einen Termin mit dem Gegner ab und trage ihn direkt ein.
                </p>
              )}
              {(verlegung.vorschlaege ?? []).map((v) => {
                const gewaehlt = verlegung.gewaehlt.includes(v.datum);
                const iso = new Date(`${v.datum}T${v.uhrzeit || "19:30"}:00`).toISOString();
                const voll = !gewaehlt && verlegung.gewaehlt.length >= VERLEGUNG_MAX_VORSCHLAEGE;
                return (
                  <label
                    key={v.datum}
                    className="flex items-start gap-2 text-sm p-2 rounded-md border bg-white"
                    style={{ opacity: voll ? 0.5 : 1, borderColor: gewaehlt ? COLORS.konflikt : undefined }}
                  >
                    <input type="checkbox" checked={gewaehlt} disabled={voll || verlegungLadend} onChange={() => vorschlagUmschalten(v.datum)} className="mt-1" />
                    <span>
                      <span className="font-semibold">{wochentagLang(iso)}, {formatDatum(iso)}</span> · {v.uhrzeit || "19:30"} Uhr
                      {v.hinweis && <span className="block text-[11px] text-gray-400">{v.hinweis}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          {!verlegung.vorschlaegeLaedt && (
            <div className="rounded-md border p-2.5 mb-3 bg-white">
              <p className="text-xs font-semibold mb-1.5" style={{ color: COLORS.anthracite }}>Eigenen Termin ergänzen</p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={verlegung.eigenesDatum ?? ""}
                  min={tagesSchluessel(new Date())}
                  onChange={(e) => setVerlegung({ ...verlegung, eigenesDatum: e.target.value })}
                  className="border rounded-md px-2 py-1 text-sm"
                />
                <input
                  type="time"
                  value={verlegung.eigeneZeit ?? (uhrzeit(verlegung.spiel.datum) || "19:30")}
                  onChange={(e) => setVerlegung({ ...verlegung, eigeneZeit: e.target.value })}
                  className="border rounded-md px-2 py-1 text-sm"
                />
                <button onClick={eigenenTerminHinzufuegen} disabled={verlegungLadend} className="px-3 py-1 rounded-md text-xs border font-semibold">
                  Zur Auswahl hinzufügen
                </button>
              </div>
            </div>
          )}

          {(verlegung.vorschlaegeHinweise ?? []).map((h, i) => (
            <p key={i} className="text-[11px] mb-2" style={{ color: COLORS.konflikt }}>{h}</p>
          ))}
          {verlegungFehler && (
            <p className="text-xs font-semibold mb-3 p-2 rounded-md" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
              {verlegungFehler}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={terminUmfrageSenden}
              disabled={verlegungLadend || verlegung.vorschlaegeLaedt || verlegung.gewaehlt.length === 0}
              className="px-4 py-2 rounded-md text-white text-sm font-semibold"
              style={{ background: COLORS.orange, opacity: verlegungLadend || verlegung.vorschlaegeLaedt || verlegung.gewaehlt.length === 0 ? 0.5 : 1 }}
            >
              {verlegungLadend ? "Wird gesendet…" : `Terminabfrage senden${verlegung.gewaehlt.length > 0 ? ` (${verlegung.gewaehlt.length})` : ""}`}
            </button>
            <button onClick={() => setVerlegung({ ...verlegung, schritt: "frage" })} disabled={verlegungLadend} className="px-4 py-2 rounded-md text-sm border">
              Zurück
            </button>
            <button onClick={() => setVerlegung(null)} disabled={verlegungLadend} className="px-4 py-2 rounded-md text-sm border">
              Abbrechen
            </button>
          </div>
          <p className="text-[11px] text-gray-400 mt-2">
            Die Verbandsfristen für Verlegungen werden nicht geprüft. Vor dem Ansetzen bitte mit dem Gegner abstimmen.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex gap-2">
          {["Hinrunde", "Rückrunde"].map((r) => (
            <button
              key={r}
              onClick={() => setRunde(r)}
              className="px-4 py-1.5 rounded-full text-sm font-semibold transition"
              style={
                runde === r
                  ? { background: COLORS.orange, color: "white" }
                  : { background: "#fff", color: COLORS.anthracite, border: "1px solid #ddd" }
              }
            >
              {r}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <SpieleExportMenu spiele={spiele} mannschaftName={mannschaftsName} profil={profil} />
          {darfMannschaftVerwalten(profil, saison.mannschaft_id) && (
            <button
              onClick={aktualisieren}
              className="px-3 py-1.5 rounded-md text-white text-xs font-semibold"
              style={{ background: COLORS.orange, opacity: aktualisiertLadend ? 0.6 : 1 }}
              disabled={aktualisiertLadend}
            >
              {aktualisiertLadend ? "Lädt…" : "Jetzt aktualisieren"}
            </button>
          )}
        </div>
      </div>
      {fehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
      <AbrufStatus status={status} />

      <VerlegungsRueckfragen profil={profil} mannschaftId={saison.mannschaft_id} onPruefen={(spiel) => rueckfrageBearbeiten(spiel)} />

      {aufstellungFuer && (
        <AufstellungFenster
          spiel={aufstellungFuer}
          kandidaten={kandidatenFuer(aufstellungFuer.id)}
          meldung={meldung}
          benoetigt={benoetigteSpieler}
          darfBearbeiten={darfPlanen}
          vorhanden={aufstellungen[aufstellungFuer.id] ?? null}
          mannschaftName={mannschaftsName}
          onSchliessen={() => setAufstellungFuer(null)}
          onGespeichert={() => laden(true)}
        />
      )}

      {anfrageDialog && (
        <AushilfeAnfrageDialog
          info={anfrageDialog}
          onAbbrechen={() => setAnfrageDialog(null)}
          onSenden={aushilfeAnfrageSenden}
        />
      )}

      <p className="text-xs text-gray-400 flex items-center gap-1 landscape:hidden md:hidden">
        <HelpCircle size={12} className="shrink-0" />
        Tipp: Im Querformat siehst du mehr Spieltage gleichzeitig — dreh dein Handy zum Planen am besten quer.
      </p>

      {spiele.length === 0 ? (
        <Leerzustand text={`Noch keine Spiele für die ${runde} hinterlegt.`} />
      ) : (
        <>
          {darfPlanen && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border"
              style={{ background: schreibschutzAus ? "#FBE2DA" : COLORS.paper }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {schreibschutzAus ? <Unlock size={15} style={{ color: COLORS.orangeDeep }} /> : <Lock size={15} className="text-gray-400" />}
                <p className="text-xs" style={{ color: schreibschutzAus ? COLORS.orangeDeep : "#6b7280" }}>
                  {schreibschutzAus
                    ? "Schreibschutz aufgehoben — du kannst jetzt für deine Spieler eintragen. Jeder Eintrag wird mit deinem Namen gekennzeichnet."
                    : "Schreibschutz aktiv — du kannst nur für dich selbst eintragen."}
                </p>
              </div>
              <button
                onClick={schreibschutzUmschalten}
                className="text-xs px-3 py-1.5 rounded-md font-semibold shrink-0"
                style={schreibschutzAus
                  ? { background: COLORS.orangeDeep, color: "white" }
                  : { border: `1px solid ${COLORS.petrol}`, color: COLORS.petrol }}
              >
                {schreibschutzAus ? "Wieder sperren" : "Schreibschutz aufheben"}
              </button>
            </div>
          )}

          {/* Hochformat auf dem Handy: Karten statt Tabelle — eine Karte je Spieltag */}
          <div className="sm:hidden space-y-3">
            {verlegungFormular}
            {spiele.map((s) => {
              const gesperrt = spielGesperrt(s);
              const termin = effektivesSpielDatum(s);
              const eigenerStatus = meldungen[s.id]?.[profil.id] ?? "offen";
              const ja = countJa(s.id);
              const kritisch = ja < benoetigteSpieler;
              const tag = termin?.slice(0, 10);
              const parallel = (tag && ueberschneidungen[tag]) || [];
              const helfer = aushilfen.filter((a) => a.spiel_id === s.id);
              const meineSchicht = schichtSichtbarFuer(profil, profil) ? schichtFuerDatum(profil, termin) : null;
              const vorbei = spielVorbei(s);

              return (
                <div
                  key={s.id}
                  id={`spielkarte-${s.id}`}
                  className="bg-white rounded-lg border overflow-hidden scroll-mt-4"
                  style={{ ...(vorbei ? { opacity: 0.55 } : {}), ...(hervorgehobenSpielId === s.id ? { borderColor: COLORS.orange, borderWidth: 2 } : {}) }}
                >
                  <div className="p-3" style={{ background: vorbei ? "#6B6B63" : gesperrt ? "#4A4A44" : parallel.length > 0 ? COLORS.konflikt : COLORS.petrolDark }}>
                    <div className="flex items-start justify-between gap-2 text-white">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm">
                          <span style={verlegungMitAltemTermin(s) ? { textDecoration: "line-through", opacity: 0.6 } : {}}>
                            {wochentagLang(s.datum)}, {formatDatum(s.datum)}
                          </span>
                          {verlegungMitAltemTermin(s) && <span className="block">→ {wochentagLang(s.verlegt_auf)}, {formatDatum(s.verlegt_auf)}</span>}
                          {s.verlegt && s.verlegt_auf && (vomVerbandVerlegt(s) || !verlegungMitAltemTermin(s)) && (
                            <span className="block text-[11px] font-normal opacity-90">
                              {verlegungMitAltemTermin(s) ? "vom Verband verlegt" : "verlegt (laut Verband)"}
                            </span>
                          )}
                        </p>
                        <p className="text-xs opacity-90">
                          {uhrzeit(termin) && `${uhrzeit(termin)} · `}
                          {s.ist_heimspiel ? "Heim" : "Auswärts"} gegen {s.ist_heimspiel ? s.gastteam : s.heimteam}
                        </p>
                        {gesperrt && <p className="text-[11px] font-semibold mt-1">verlegt · Termin offen</p>}
                        {parallel.length > 0 && !gesperrt && (
                          <p className="text-[11px] font-semibold mt-1 flex items-center gap-1">
                            <CalendarClock size={11} /> parallel: {parallel.map((u) => u.mannschaftName).join(", ")}
                          </p>
                        )}
                      </div>
                      {darfPlanen && (
                        <button onClick={() => verlegungOeffnen(s)} className="text-[11px] underline shrink-0 opacity-90">
                          {s.verlegt ? "ändern" : "verlegen"}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 space-y-3">
                    {/* Eigene Rückmeldung groß und gut treffbar */}
                    {eigeneMannschaft ? (
                    <div>
                      <p className="text-xs text-gray-500 mb-1">
                        Deine Rückmeldung
                        {meineSchicht && <span className="ml-1">· {SCHICHT_STIL[meineSchicht]?.kuerzel}schicht</span>}
                      </p>
                      <button
                        onClick={() => toggle(s.id, profil.id)}
                        disabled={gesperrt}
                        className="w-full py-3 rounded-md text-sm font-semibold flex items-center justify-center gap-2"
                        style={
                          gesperrt
                            ? { background: "#E3E3DF", color: "#8a8a82" }
                            : eigenerStatus === "ja"
                            ? { background: "#DDF0EA", color: COLORS.petrol }
                            : eigenerStatus === "nein"
                            ? { background: "#FBE2DA", color: COLORS.orangeDeep }
                            : eigenerStatus === "krank"
                            ? { background: ABWESENHEIT_STIL.krank.background, color: ABWESENHEIT_STIL.krank.color }
                            : { background: "#F1F1EF", color: "#777" }
                        }
                      >
                        {gesperrt ? <CalendarClock size={16} /> : eigenerStatus === "ja" ? <Check size={16} /> : eigenerStatus === "nein" ? <X size={16} /> : eigenerStatus === "krank" ? <Thermometer size={16} /> : <HelpCircle size={16} />}
                        {gesperrt ? "verlegt" : eigenerStatus === "ja" ? "Ich kann" : eigenerStatus === "nein" ? "Ich kann nicht" : eigenerStatus === "krank" ? "Krank gemeldet (antippen, wenn du wieder kannst)" : "Antippen zum Eintragen"}
                      </button>
                    </div>
                    ) : (
                      <p className="text-xs text-gray-500 p-2 rounded-md" style={{ background: COLORS.paper }}>
                        Fremde Mannschaft — du siehst die Planung nur zur Information.
                      </p>
                    )}

                    {/* Übrige Mannschaft kompakt */}
                    <details open={!eigeneMannschaft}>
                      <summary className="text-xs text-gray-500 cursor-pointer">
                        {eigeneMannschaft ? "Mannschaft anzeigen" : "Rückmeldungen der Mannschaft"}
                      </summary>
                      <div className="mt-2 space-y-1">
                        {spieler.filter((sp) => eigeneMannschaft ? sp.id !== profil.id : true).map((sp) => {
                          const st = meldungen[s.id]?.[sp.id] ?? "offen";
                          const herkunft = gesetztVon[`${s.id}:${sp.id}`];
                          const schicht = schichtSichtbarFuer(sp, profil) ? schichtFuerDatum(sp, termin) : null;
                          const abwesend = abwesenheitFuer(abwesenheiten, sp.id, termin);
                          return (
                            <button
                              key={sp.id}
                              onClick={() => toggle(s.id, sp.id)}
                              disabled={gesperrt || !(darfPlanen && schreibschutzAus)}
                              className="w-full flex items-center justify-between gap-2 text-xs py-1"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Avatar person={sp} groesse={22} />
                                <span className="truncate">{sp.vorname} {sp.nachname}</span>
                                {schicht && (
                                  <span className="text-[9px] px-1 rounded" style={{ background: SCHICHT_STIL[schicht]?.background, color: SCHICHT_STIL[schicht]?.color }}>
                                    {SCHICHT_STIL[schicht]?.kuerzel}
                                  </span>
                                )}
                                {abwesend && st !== "krank" && (
                                  <span
                                    className="text-[9px] px-1 rounded"
                                    style={ABWESENHEIT_STIL[abwesend.grund] ?? ABWESENHEIT_STIL.sonstiges}
                                    title={abwesend.notiz ?? undefined}
                                  >
                                    {(ABWESENHEIT_STIL[abwesend.grund] ?? ABWESENHEIT_STIL.sonstiges).kuerzel}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-right">
                                <span
                                  className="px-2 py-0.5 rounded-md font-semibold"
                                  style={st === "ja" ? { background: "#DDF0EA", color: COLORS.petrol } : st === "nein" ? { background: "#FBE2DA", color: COLORS.orangeDeep } : st === "krank" ? { background: ABWESENHEIT_STIL.krank.background, color: ABWESENHEIT_STIL.krank.color } : { background: "#F1F1EF", color: "#999" }}
                                >
                                  {st === "ja" ? "Kann" : st === "nein" ? "Kann nicht" : st === "krank" ? "Krank" : "Offen"}
                                </span>
                                {meldungMeta(gemeldetAm[`${s.id}:${sp.id}`], herkunft) && (
                                  <span className="block text-[10px] text-gray-400 mt-0.5 whitespace-nowrap">
                                    {meldungMeta(gemeldetAm[`${s.id}:${sp.id}`], herkunft)}
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                        {helfer.map((a) => (
                          <div key={a.spieler_id} className="w-full flex items-center justify-between gap-2 text-xs py-1">
                            <span className="flex items-center gap-2 min-w-0">
                              <Avatar person={a.person} groesse={22} />
                              <span className="truncate">{a.person?.vorname} {a.person?.nachname}</span>
                              <span className="text-[9px] px-1 rounded" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
                                Aushilfe
                              </span>
                            </span>
                            <span className="px-2 py-0.5 rounded-md font-semibold shrink-0" style={{ background: "#DDF0EA", color: COLORS.petrol }}>
                              Hilft aus
                            </span>
                          </div>
                        ))}
                        {krankeAushilfen.filter((a) => a.spiel_id === s.id).map((a) => (
                          <div key={`krank-${a.spieler_id}`} className="w-full flex items-center justify-between gap-2 text-xs py-1">
                            <span className="flex items-center gap-2 min-w-0">
                              <Avatar person={a.person} groesse={22} />
                              <span className="truncate">{a.person?.vorname} {a.person?.nachname}</span>
                              <span className="text-[9px] px-1 rounded" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
                                Aushilfe
                              </span>
                            </span>
                            <span className="px-2 py-0.5 rounded-md font-semibold shrink-0" style={{ background: ABWESENHEIT_STIL.krank.background, color: ABWESENHEIT_STIL.krank.color }}>
                              Krank
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t">
                      <span
                        className="px-2 py-1 rounded-md text-xs font-bold flex items-center gap-1"
                        style={kritisch ? { background: COLORS.orange, color: "white" } : { background: "#E4F2EE", color: COLORS.petrol }}
                      >
                        {kritisch && <AlertTriangle size={12} />}
                        {ja}/{benoetigteSpieler} zugesagt
                        {helfer.length > 0 && (
                          <span className="font-normal opacity-80">
                            (davon {helfer.length === 1 ? "1 Aushilfe" : `${helfer.length} Aushilfen`})
                          </span>
                        )}
                      </span>
                      <span className="flex flex-col items-end gap-1">
                        {kritisch && !gesperrt && <AushilfeStatus spiel={s} />}
                        {!gesperrt && (aufstellungen[s.id] || (darfPlanen && ja >= benoetigteSpieler)) && (
                          <button
                            onClick={() => setAufstellungFuer(s)}
                            className="text-xs underline font-semibold"
                            style={{ color: aufstellungen[s.id] ? COLORS.petrol : COLORS.orangeDeep }}
                          >
                            {aufstellungen[s.id] ? "Spielaufstellung ansehen" : "Spielaufstellung fertigstellen"}
                          </button>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div ref={tabellenBehaelter} className="hidden sm:block bg-white rounded-lg border overflow-auto max-h-[75vh]">
            {verlegungFormular}

            <table className="w-full text-sm min-w-[640px]">
              <thead className="sticky top-0 z-20">
                <tr style={{ background: COLORS.petrolDark }} className="text-white">
                  <th
                    className="p-3 text-left font-medium sticky left-0 z-30"
                    style={{ background: COLORS.petrolDark }}
                  >
                    Spieler
                  </th>
                  {spiele.map((s) => {
                    const tag = effektivesSpielDatum(s)?.slice(0, 10);
                    const parallel = (tag && ueberschneidungen[tag]) || [];
                    const hatUeberschneidung = parallel.length > 0;
                    const gesperrt = spielGesperrt(s);
                    const vorbei = spielVorbei(s);
                    const kopfStil = vorbei
                      ? { background: "#6B6B63", opacity: 0.75 }
                      : gesperrt
                      ? { background: "#4A4A44", borderBottom: "3px solid #6b6b63" }
                      : hatUeberschneidung
                      ? { background: COLORS.konflikt, borderBottom: `3px solid ${COLORS.konfliktHell}` }
                      : {};
                    return (
                      <th
                        key={s.id}
                        data-spiel={s.id}
                        className="p-3 text-center font-medium min-w-[128px]"
                        style={{ background: COLORS.petrolDark, ...kopfStil, ...(hervorgehobenSpielId === s.id ? { boxShadow: `inset 0 0 0 3px ${COLORS.orange}` } : {}) }}
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span style={verlegungMitAltemTermin(s) ? { textDecoration: "line-through", opacity: 0.6 } : {}}>
                            {wochentagLang(s.datum)}, {formatDatum(s.datum)}
                          </span>
                          {hatUeberschneidung && !gesperrt && <CalendarClock size={13} />}
                        </div>
                        {!verlegungMitAltemTermin(s) && uhrzeit(s.datum) && (
                          <div className="text-[11px] font-normal opacity-80">{uhrzeit(s.datum)}</div>
                        )}
                        {verlegungMitAltemTermin(s) && (
                          <div className="text-[11px] font-semibold mt-0.5">
                            → {wochentagLang(s.verlegt_auf)}, {formatDatum(s.verlegt_auf)}
                            {uhrzeit(s.verlegt_auf) && <span className="block font-normal opacity-90">{uhrzeit(s.verlegt_auf)}</span>}
                          </div>
                        )}
                        {s.verlegt && s.verlegt_auf && (vomVerbandVerlegt(s) || !verlegungMitAltemTermin(s)) && (
                          <div className="text-[10px] font-semibold mt-0.5">
                            {verlegungMitAltemTermin(s) ? "vom Verband verlegt" : "verlegt (laut Verband)"}
                          </div>
                        )}
                        {gesperrt && <div className="text-[10px] font-semibold mt-0.5">verlegt · Termin offen</div>}
                        {vorbei && <div className="text-[10px] font-semibold mt-0.5">gespielt</div>}
                        <div className="text-[11px] font-normal opacity-80">
                          <span
                            className="inline-block px-1.5 py-0.5 rounded-full text-[10px] font-semibold mb-0.5"
                            style={s.ist_heimspiel
                              ? { background: "rgba(255,255,255,0.18)" }
                              : { background: "rgba(226,99,43,0.85)" }}
                          >
                            {s.ist_heimspiel ? "Heim" : "Auswärts"}
                          </span>
                          <span className="block">{s.ist_heimspiel ? s.gastteam : s.heimteam}</span>
                        </div>
                        {hatUeberschneidung && !gesperrt && (
                          <div className="text-[10px] font-semibold mt-1 leading-tight">
                            parallel: {parallel.map((u) => u.mannschaftName).join(", ")}
                          </div>
                        )}
                        {darfPlanen && (
                          <button
                            onClick={() => verlegungOeffnen(s)}
                            className="text-[10px] font-normal underline mt-1 opacity-80"
                          >
                            {s.verlegt ? "Verlegung ändern" : "verlegen"}
                          </button>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {spieler.map((sp) => (
                  <tr key={sp.id} className="border-t">
                    <td className="p-3 font-medium sticky left-0 z-10 bg-white">
                      <div className="flex items-center gap-2">
                        <Avatar person={sp} groesse={28} />
                        <span className="whitespace-nowrap">{sp.vorname} {sp.nachname}</span>
                      </div>
                    </td>
                    {spiele.map((s) => {
                      const status = meldungen[s.id]?.[sp.id] ?? "offen";
                      const gesperrt = spielGesperrt(s);
                      const fremdeZeile = sp.id !== profil.id;
                      const darfSetzen = !gesperrt && (!fremdeZeile || (darfPlanen && schreibschutzAus));
                      const eigeneZeile = darfSetzen; // steuert Klickbarkeit und Deckkraft
                      const herkunft = gesetztVon[`${s.id}:${sp.id}`];
                      const tag = effektivesSpielDatum(s)?.slice(0, 10);
                      const hatUeberschneidung = tag && ueberschneidungen[tag]?.length > 0;
                      const schicht = schichtSichtbarFuer(sp, profil) ? schichtFuerDatum(sp, s.datum) : null;
                      const schichtStil = schicht ? SCHICHT_STIL[schicht] : null;
                      const vorbei = spielVorbei(s);
                      const abwesend = abwesenheitFuer(abwesenheiten, sp.id, effektivesSpielDatum(s));
                      const abwesendStil = abwesend ? (ABWESENHEIT_STIL[abwesend.grund] ?? ABWESENHEIT_STIL.sonstiges) : null;
                      const style =
                        status === "ja"
                          ? { background: "#DDF0EA", color: COLORS.petrol }
                          : status === "nein"
                          ? { background: "#FBE2DA", color: COLORS.orangeDeep }
                          : status === "krank"
                          ? { background: ABWESENHEIT_STIL.krank.background, color: ABWESENHEIT_STIL.krank.color }
                          : { background: "#F1F1EF", color: "#999" };
                      return (
                        <td
                          key={s.id}
                          className="p-2 text-center"
                          style={{
                            ...(gesperrt ? { background: "#EFEFEC" } : hatUeberschneidung ? { background: COLORS.konfliktHell } : {}),
                            ...(vorbei ? { opacity: 0.5 } : {}),
                          }}
                        >
                          <button
                            onClick={() => toggle(s.id, sp.id)}
                            disabled={!eigeneZeile}
                            className="w-full py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1"
                            style={
                              gesperrt
                                ? { background: "#E3E3DF", color: "#8a8a82", cursor: "default" }
                                : { ...style, opacity: eigeneZeile ? 1 : 0.7, cursor: eigeneZeile ? "pointer" : "default" }
                            }
                          >
                            {gesperrt && <CalendarClock size={13} />}
                            {!gesperrt && status === "ja" && <Check size={13} />}
                            {!gesperrt && status === "nein" && <X size={13} />}
                            {!gesperrt && status === "offen" && <HelpCircle size={13} />}
                            {!gesperrt && status === "krank" && <Thermometer size={13} />}
                            {gesperrt ? "verlegt" : status === "ja" ? "Kann" : status === "nein" ? "Kann nicht" : status === "krank" ? "Krank" : "Offen"}
                          </button>
                          {!gesperrt && meldungMeta(gemeldetAm[`${s.id}:${sp.id}`], herkunft) && (
                            <span className="block text-[9px] text-gray-400 mt-0.5 leading-tight whitespace-nowrap">
                              {meldungMeta(gemeldetAm[`${s.id}:${sp.id}`], herkunft)}
                            </span>
                          )}
                          {abwesendStil && !gesperrt && status !== "krank" && (
                            <span
                              className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold"
                              style={{ background: abwesendStil.background, color: abwesendStil.color }}
                              title={abwesend.notiz ?? `${sp.vorname} fällt vom ${formatDatum(abwesend.von)} bis ${formatDatum(abwesend.bis)} aus`}
                            >
                              {abwesendStil.kuerzel}
                            </span>
                          )}
                          {schichtStil && (
                            <span
                              className="mt-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold"
                              style={{ background: schichtStil.background, color: schichtStil.color }}
                              title={`${sp.vorname} hat in dieser Woche ${schicht}`}
                            >
                              <Clock size={9} /> {schichtStil.kuerzel}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {(aushilfen.length > 0 || krankeAushilfen.length > 0) && [...new Set([...aushilfen, ...krankeAushilfen].map((a) => a.spieler_id))].map((helferId) => {
                  const helferEintraege = aushilfen.filter((a) => a.spieler_id === helferId);
                  const krankEintraege = krankeAushilfen.filter((a) => a.spieler_id === helferId);
                  const person = helferEintraege[0]?.person ?? krankEintraege[0]?.person;
                  return (
                    <tr key={`aushilfe-${helferId}`} className="border-t" style={{ background: "#FCF7F3" }}>
                      <td className="p-3 font-medium sticky left-0 z-10" style={{ background: "#FCF7F3" }}>
                        <div className="flex items-center gap-2">
                          <Avatar person={person} groesse={28} />
                          <span className="min-w-0">
                            <span className="whitespace-nowrap block">
                              {person ? `${person.vorname} ${person.nachname}` : "Aushilfe"}
                            </span>
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded-full inline-block mt-0.5"
                              style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}
                            >
                              Aushilfe · {helferEintraege[0]?.mannschaftName ?? krankEintraege[0]?.mannschaftName}
                            </span>
                          </span>
                        </div>
                      </td>
                      {spiele.map((s) => {
                        const hilftHier = helferEintraege.some((a) => a.spiel_id === s.id);
                        const krankHier = krankEintraege.some((a) => a.spiel_id === s.id);
                        return (
                          <td key={s.id} className="p-2 text-center">
                            {hilftHier ? (
                              <span
                                className="w-full py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1"
                                style={{ background: "#DDF0EA", color: COLORS.petrol }}
                              >
                                <Check size={13} /> Hilft aus
                              </span>
                            ) : krankHier ? (
                              <span
                                className="w-full py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1"
                                style={{ background: ABWESENHEIT_STIL.krank.background, color: ABWESENHEIT_STIL.krank.color }}
                              >
                                <Thermometer size={13} /> Krank
                              </span>
                            ) : (
                              <span className="text-xs text-gray-300">–</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t">
                  <td className="p-3 text-xs font-semibold text-gray-500 sticky left-0 z-10 bg-white">Zusagen</td>
                  {spiele.map((s) => {
                    const ja = countJa(s.id);
                    const kritisch = ja < benoetigteSpieler;
                    const tag = s.datum?.slice(0, 10);
                    const hatUeberschneidung = tag && ueberschneidungen[tag]?.length > 0;
                    return (
                      <td key={s.id} className="p-2 text-center" style={hatUeberschneidung ? { background: COLORS.konfliktHell } : {}}>
                        <div
                          className="mx-auto w-fit px-2 py-1 rounded-md text-xs font-bold flex items-center gap-1"
                          style={kritisch ? { background: COLORS.orange, color: "white" } : { background: "#E4F2EE", color: COLORS.petrol }}
                        >
                          {kritisch && <AlertTriangle size={12} />}
                          {ja}/{benoetigteSpieler} zugesagt
                        </div>
                        {countAushilfen(s.id) > 0 && (
                          <div className="text-[9px] text-gray-400 mt-0.5">
                            inkl. {countAushilfen(s.id) === 1 ? "1 Aushilfe" : `${countAushilfen(s.id)} Aushilfen`}
                          </div>
                        )}
                        {kritisch && !spielGesperrt(s) && (
                          <div className="mt-1 flex justify-center">
                            <AushilfeStatus spiel={s} klein />
                          </div>
                        )}
                        {!spielGesperrt(s) && (aufstellungen[s.id] || (darfPlanen && ja >= benoetigteSpieler)) && (
                          <button
                            onClick={() => setAufstellungFuer(s)}
                            className="mt-1 text-[10px] underline font-semibold block mx-auto"
                            style={{ color: aufstellungen[s.id] ? COLORS.petrol : COLORS.orangeDeep }}
                          >
                            {aufstellungen[s.id] ? "Spielaufstellung ansehen" : "Spielaufstellung fertigstellen"}
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>

          {spiele.some((s) => countJa(s.id) < benoetigteSpieler) && (
            <div className="flex items-start gap-2 p-3 rounded-md text-sm" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">Zu wenige Zusagen</p>
                <p className="text-xs mt-0.5">
                  Mindestens ein Spiel hat aktuell weniger als {benoetigteSpieler} Zusagen (benötigte Spieleranzahl für diese Liga). Alle Spieler wurden bzw. werden per E-Mail informiert.
                </p>
              </div>
            </div>
          )}

          {spiele.some((s) => s.datum && ueberschneidungen[s.datum.slice(0, 10)]?.length > 0) && (
            <div
              className="rounded-md text-sm overflow-hidden"
              style={{ background: COLORS.konfliktHell, color: COLORS.konfliktDunkel, border: `1px solid ${COLORS.konflikt}` }}
            >
              <div className="flex items-center gap-2 px-3 py-2 font-semibold text-white" style={{ background: COLORS.konflikt }}>
                <CalendarClock size={16} className="shrink-0" />
                Terminüberschneidung mit Nachbar-Mannschaft
              </div>
              <div className="p-3 space-y-2">
                <p className="text-xs opacity-80">
                  An diesen Tagen spielt eine Nachbar-Mannschaft gleichzeitig — Aushilfen von dort stehen euch also nicht zur Verfügung.
                  Die betroffenen Spalten in der Tabelle sind violett hinterlegt.
                </p>
                {spiele
                  .filter((s) => s.datum && ueberschneidungen[s.datum.slice(0, 10)]?.length > 0)
                  .map((s) => (
                    <div key={s.id} className="text-xs rounded-md bg-white/70 p-2">
                      <p className="font-semibold">{formatDatum(s.datum)}</p>
                      <p className="mt-0.5">
                        Eigenes Spiel {s.ist_heimspiel ? "(Heimspiel)" : "(Auswärtsspiel)"} gegen {s.ist_heimspiel ? s.gastteam : s.heimteam}
                      </p>
                      {ueberschneidungen[s.datum.slice(0, 10)].map((u, i) => (
                        <p key={i} className="mt-0.5 flex items-start gap-1">
                          <CalendarClock size={11} className="mt-0.5 shrink-0" />
                          <span>
                            <span className="font-semibold">{u.mannschaftName}</span> spielt ebenfalls —{" "}
                            {u.istHeimspiel ? "Heimspiel" : "Auswärtsspiel"} gegen {u.gegner}
                          </span>
                        </p>
                      ))}
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-gray-400">
            <span className="flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm inline-block" style={{ background: COLORS.orange }} /> zu wenige Zusagen
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm inline-block" style={{ background: COLORS.konflikt }} /> Terminüberschneidung
            </span>
            <span className="flex items-center gap-1">
              <Clock size={11} /> Schicht des Spielers in dieser Woche
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm inline-block" style={{ background: "#6B6B63" }} /> Spieltag vorbei
            </span>
            <span className="flex items-center gap-1">
              <span className="px-1 rounded text-[10px] font-semibold" style={ABWESENHEIT_STIL.krank}>krank</span>
              <span className="px-1 rounded text-[10px] font-semibold" style={ABWESENHEIT_STIL.urlaub}>Urlaub</span>
              längerer Ausfall
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Spielbögen (PDF des Verbands) ----------
   Der offizielle Spielbericht wird im Browser aus dem PDF gelesen (pdf.js), geprüft
   (Summen von Punkten, Sätzen und Bällen müssen stimmen) und als Tabelle gespeichert. */

/* Spielbogen-Auswertung: liest den "Spielbericht" (PUNKTMANNSCHAFTSSPIEL) des Kreisfachverbands als Text.
   Eingabe sind Textzeilen, in denen die Spalten des Bogens an derselben Stelle stehen (wie bei pdftotext -layout).
   Dieselbe Datei wird in der App und für den Sammelimport aus der ZIP benutzt. */

function zeilenAusPdfItems(items, zeichenBreite = 4.6) {
  const reihen = [];
  for (const it of items) {
    const str = it.str;
    if (!str || !str.trim()) continue;
    const x = it.transform[4];
    const y = it.transform[5];
    let reihe = reihen.find((r) => Math.abs(r.y - y) <= 3.5);
    if (!reihe) { reihe = { y, teile: [] }; reihen.push(reihe); }
    reihe.teile.push({ x, str, breite: it.width ?? str.length * zeichenBreite });
  }
  reihen.sort((a, b) => b.y - a.y);
  return reihen.map((r) => {
    r.teile.sort((a, b) => a.x - b.x);
    let zeile = "";
    let letztesEnde = null;
    for (const t of r.teile) {
      let spalte = Math.round(t.x / zeichenBreite);
      if (spalte <= zeile.length) {
        const luecke = letztesEnde === null ? 1 : t.x - letztesEnde;
        spalte = zeile.length + (luecke > 1.2 && zeile.length > 0 ? 1 : 0);
      }
      zeile += " ".repeat(Math.max(0, spalte - zeile.length)) + t.str;
      letztesEnde = t.x + t.breite;
    }
    return zeile;
  });
}

function sbSpielzeitAusDatum(iso) {
  const [j, m] = iso.split("-").map(Number);
  const start = m >= 7 ? j : j - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, "0")}`;
}

function sbPaar(t) {
  const m = String(t ?? "").match(/^(\d+):(\d+)$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}


// Einzel- und Doppelspiele der Tabelle unter "Nr Mannschaft A … Nr Mannschaft B …"
function tabelleLesen(zeilen, tabKopf) {
  const nrB = zeilen[tabKopf].indexOf("Nr", zeilen[tabKopf].indexOf("Nr") + 2);
  const partien = [];
  let nichtGespielt = 0;
  const unbekannt = [];
  for (let i = tabKopf + 1; i < zeilen.length; i++) {
    const z = zeilen[i];
    if (/Unterschriften unter dem Spielbericht|Bestätigung des Online-Berichtes|tischtennislive\.de/.test(z)) break;
    if (!z.trim()) continue;
    let linkeSeite, label2, rest, label1;
    const alt = z.match(/^\s*([DE]\d)\s+(\S.*?)\s{2,}([DE]\d)\s+(\S.*)$/);
    if (alt) {
      label1 = alt[1]; linkeSeite = alt[2].trim(); label2 = alt[3]; rest = alt[4];
    } else if (nrB > 0) {
      const ml = z.substring(0, nrB).match(/^\s*([DE]\d)\s+(\S.*?)\s*$/);
      const mr = z.substring(nrB).match(/^\s*([DE]\d)\s+(\S.*)$/);
      if (!ml || !mr) { unbekannt.push(z.trim()); continue; }
      label1 = ml[1]; linkeSeite = ml[2].trim(); label2 = mr[1]; rest = mr[2];
    } else { unbekannt.push(z.trim()); continue; }
    const schnitt = rest.search(/\s\d+:\d+(\s|$)|\s{2,}:\s/);
    const nameB = (schnitt >= 0 ? rest.substring(0, schnitt) : rest).trim();
    const werte = (schnitt >= 0 ? rest.substring(schnitt) : "").trim().split(/\s+/).filter((t) => /^\d+:\d+$/.test(t));
    if (werte.length < 2) { nichtGespielt++; continue; }
    const pkt = sbPaar(werte[werte.length - 1]);
    const satz = sbPaar(werte[werte.length - 2]);
    const saetze = werte.slice(0, -2).map(sbPaar).filter(Boolean);
    partien.push({
      art: label1[0] === "D" ? "doppel" : "einzel",
      nr_heim: label1, nr_gast: label2,
      heim: linkeSeite, gast: nameB,
      saetze,
      satz_heim: satz[0], satz_gast: satz[1],
      pkt_heim: pkt[0], pkt_gast: pkt[1],
    });
  }
  return { partien, nichtGespielt, unbekannt };
}

// Gegenprobe: stimmen die Summen unter dem Bogen mit den gelesenen Spielen überein?
function summenPruefen(partien, punkt, satzSumme, ball) {
  const eigene = {
    punkt: [partien.reduce((a, p) => a + p.pkt_heim, 0), partien.reduce((a, p) => a + p.pkt_gast, 0)],
    satz: [partien.reduce((a, p) => a + p.satz_heim, 0), partien.reduce((a, p) => a + p.satz_gast, 0)],
    ball: [0, 0],
  };
  for (const p of partien) for (const s of p.saetze) { eigene.ball[0] += s[0]; eigene.ball[1] += s[1]; }
  const stimmt = (a, b) => !b || (a[0] === b[0] && a[1] === b[1]);
  const geprueft = stimmt(eigene.punkt, punkt) && stimmt(eigene.satz, satzSumme) && stimmt(eigene.ball, ball);
  const meldung = geprueft ? null
    : `Summen passen nicht: gelesen Punkte ${eigene.punkt.join(":")} / Sätze ${eigene.satz.join(":")} / Bälle ${eigene.ball.join(":")}; Bogen sagt ${punkt?.join(":")} / ${satzSumme?.join(":")} / ${ball?.join(":")}.`;
  return { eigene, geprueft, meldung };
}

// Ausdruck der Spielbericht-Seite von TischtennisLive
function parseSpielbogenWeb(zeilen, kopf) {
  const meldungen = [];
  const mk = zeilen[kopf].match(/^\s*A\s{2,}(.+?)\s{2,}B\s{2,}(.+?)(?:\s{2,}Spielnummer.*)?$/);
  if (!mk) return { ok: false, fehler: "Die Mannschaftsnamen konnten nicht gelesen werden." };
  const heim = mk[1].trim();
  const gast = mk[2].trim();
  const vorKopf = zeilen.slice(0, kopf).map((z) => z.trim()).filter(Boolean);
  const klasse = (vorKopf.find((z) => /Kreis|Liga|Klasse/i.test(z)) ?? "").replace(/\s{2,}.*$/, "") || null;
  const nummerZeile = zeilen.slice(kopf, kopf + 4).join("\n");
  const spielnummer = nummerZeile.match(/\b([A-Z]{2}\d{4})\b/)?.[1] ?? null;
  const datumText = nummerZeile.match(/(\d{2}\.\d{2}\.\d{4})/)?.[1] ?? null;
  if (!spielnummer || !datumText) return { ok: false, fehler: "Spielnummer oder Datum fehlen im Bogen." };
  const [tt, mm, jjjj] = datumText.split(".");
  const datum = `${jjjj}-${mm}-${tt}`;
  const tabKopf = zeilen.findIndex((z, i) => i > kopf && /^\s*Nr\s+Mannschaft A/.test(z));
  if (tabKopf < 0) return { ok: false, fehler: "Die Tabelle der Einzelspiele wurde nicht gefunden." };

  const aufstellung = { heim: [], gast: [] };
  const doppel = { heim: {}, gast: {} };
  let system = null;
  for (let i = kopf + 1; i < tabKopf; i++) {
    const z = zeilen[i];
    let m = z.match(/^\s*(\d)\s+(\S.*?)\s+\d{3,6}\s+(\d)\s+(\S.*?)\s+\d{3,6}(?:\s+(\S.*))?$/);
    if (m) {
      aufstellung.heim[Number(m[1]) - 1] = m[2].trim();
      aufstellung.gast[Number(m[3]) - 1] = m[4].trim();
      if (m[5] && /^\d+er\b/.test(m[5].trim())) system = m[5].trim();
      continue;
    }
    m = z.match(/^\s*D(\d)\s+(\S.*?)\s+\/\s+(\S.*?)\s{2,}D(\d)\s+(\S.*?)\s+\/\s+(\S.*?)\s*$/);
    if (m) { doppel.heim["D" + m[1]] = [m[2].trim(), m[3].trim()]; doppel.gast["D" + m[4]] = [m[5].trim(), m[6].trim()]; }
  }
  aufstellung.heim = aufstellung.heim.filter(Boolean);
  aufstellung.gast = aufstellung.gast.filter(Boolean);

  const { partien, nichtGespielt, unbekannt } = tabelleLesen(zeilen, tabKopf);
  if (unbekannt.length) meldungen.push(`Unlesbare Zeilen in der Tabelle: ${unbekannt.slice(0, 3).join(" | ")}`);

  const kopfSummen = zeilen.findIndex((z) => /Bälle\s+Sätze\s+Punkte/.test(z));
  let ball = null, satzSumme = null, punkt = null;
  if (kopfSummen >= 0) {
    const m = (zeilen.slice(kopfSummen + 1, kopfSummen + 3).join(" ")).match(/(\d+)\s*:\s*(\d+)\s+(\d+)\s*:\s*(\d+)\s+(\d+)\s*:\s*(\d+)/);
    if (m) { ball = [Number(m[1]), Number(m[2])]; satzSumme = [Number(m[3]), Number(m[4])]; punkt = [Number(m[5]), Number(m[6])]; }
  }
  const { eigene, geprueft, meldung } = summenPruefen(partien, punkt, satzSumme, ball);
  if (meldung) meldungen.push(meldung);
  if (partien.length === 0) meldungen.push("Keine Spiele gefunden.");

  const text = zeilen.join("\n");
  let umgewertet = null;
  const mu = text.match(/umgewertet[\s\S]{0,80}?Ergebnis:\s*(\d+):(\d+)\s*\((\d+):(\d+)\s*Sätze\)/);
  if (mu) umgewertet = { punkte: [Number(mu[1]), Number(mu[2])], saetze: [Number(mu[3]), Number(mu[4])] };
  else if (/umgewertet/i.test(text)) umgewertet = { punkte: null, saetze: null };

  return {
    ok: partien.length > 0,
    geprueft: geprueft && partien.length > 0,
    meldungen,
    bogen: {
      spielnummer, datum, spielzeit: sbSpielzeitAusDatum(datum), runde: Number(mm) >= 7 ? 1 : 2,
      beginn: null, ende: null, klasse, ort: null, system,
      heim, gast,
      punkte_heim: punkt ? punkt[0] : eigene.punkt[0], punkte_gast: punkt ? punkt[1] : eigene.punkt[1],
      saetze_heim: satzSumme ? satzSumme[0] : eigene.satz[0], saetze_gast: satzSumme ? satzSumme[1] : eigene.satz[1],
      baelle_heim: ball ? ball[0] : eigene.ball[0], baelle_gast: ball ? ball[1] : eigene.ball[1],
      aufstellung, doppel, partien, nicht_gespielt: nichtGespielt,
      umgewertet,
    },
  };
}

function parseSpielbogen(zeilen) {
  const meldungen = [];
  const kopf = zeilen.findIndex((z) => /^\s*A\s{2,}\S.*\sB\s{2,}\S/.test(z));
  if (kopf < 0 || !zeilen.some((z) => /PUNKTMANNSCHAFTSSPIEL/i.test(z))) {
    return { ok: false, fehler: "Das ist kein Spielbogen des Verbands (Kopfzeile „A … B …“ nicht gefunden)." };
  }
  const kz = zeilen[kopf];
  // Ausdruck von der Webseite des Verbands (TischtennisLive): andere Anordnung, gleiche Inhalte
  const webDruck = /\sB\s{2,}.+\s{2,}Spielnummer/.test(kz) || zeilen.some((z) => /tischtennislive\.de.*L3=Spielbericht/.test(z));
  if (webDruck) {
    const web = parseSpielbogenWeb(zeilen, kopf);
    if (web.ok) return web;
    // Die Bögen vom Verband tragen am Fuß manchmal ebenfalls die Webadresse — dann gilt das Standardlayout
    if (/Nr\s+Mannschaft A/.test(zeilen.join("\n"))) return web;
  }
  const mk = kz.match(/^\s*A\s{2,}(.+?)\s{2,}B\s{2,}(.+?)(?:\s{2,}(\S.*))?$/);
  if (!mk) return { ok: false, fehler: "Die Mannschaftsnamen konnten nicht gelesen werden." };
  const heim = mk[1].trim();
  const gast = mk[2].trim();
  const klasse = (mk[3] ?? "").trim() || null;
  const bIdx = (/\sB\s{2,}\S/.exec(kz)?.index ?? 0) + 1;

  const metaZeile = zeilen.find((z) => /Spielnummer/.test(z)) ?? "";
  const metaIdx = metaZeile.indexOf("Spielnummer") >= 0 ? metaZeile.indexOf("Spielnummer") : 10000;
  const feld = (muster) => { for (const z of zeilen) { const m = z.match(muster); if (m) return m[1]; } return null; };

  const spielnummer = feld(/Spielnummer\s+(\S+)/);
  const datumText = feld(/Datum\s+(\d{2}\.\d{2}\.\d{4})/);
  if (!spielnummer || !datumText) return { ok: false, fehler: "Spielnummer oder Datum fehlen im Bogen." };
  const [tt, mm, jjjj] = datumText.split(".");
  const datum = `${jjjj}-${mm}-${tt}`;
  const beginn = feld(/Spielstart\s+(\d{1,2}:\d{2})/);
  const ende = feld(/Spielende\s+(\d{1,2}:\d{2})/);

  const rechtsNach = (stichwort) => {
    const i = zeilen.findIndex((z) => z.includes(stichwort));
    if (i < 0) return null;
    const spalte = zeilen[i].indexOf(stichwort);
    const text = (zeilen[i + 1] ?? "").substring(spalte).trim();
    return text && !/^(Spielsystem|VMM|Einh|Zähl|Banden|Spielstart|Spielende)/.test(text) ? text : null;
  };
  const ort = rechtsNach("Austragungsort");
  const system = rechtsNach("Spielsystem");

  // Aufstellung und Doppelpaarungen
  const ersatz = zeilen.findIndex((z, i) => i > kopf && /Ersatzspieler \/ Liga/.test(z));
  const tabKopf = zeilen.findIndex((z, i) => i > kopf && /^\s*Nr\s+Mannschaft A/.test(z));
  if (tabKopf < 0) return { ok: false, fehler: "Die Tabelle der Einzelspiele wurde nicht gefunden." };
  const aufstellungEnde = ersatz > kopf ? ersatz : tabKopf;
  const aufstellung = { heim: [], gast: [] };
  const doppel = { heim: {}, gast: {} };
  let aktuellA = null;
  let aktuellB = null;
  for (let i = kopf + 1; i < aufstellungEnde; i++) {
    const L = zeilen[i].substring(0, bIdx);
    const R = zeilen[i].substring(bIdx, metaIdx);
    const sp = (teil, seite, aktuell) => {
      let m = teil.match(/^\s*([1-9])\s+(\S.*?)(?:\s{2,}\d+)?\s*$/);
      if (m) { aufstellung[seite][Number(m[1]) - 1] = m[2].trim(); return null; }
      m = teil.match(/^\s*D(\d)\s+(\S.*?)\s*$/);
      if (m) { const p = { nr: "D" + m[1], spieler: [m[2].trim()] }; doppel[seite]["D" + m[1]] = p.spieler; return p; }
      if (/^\s*D\d\s*$/.test(teil)) return null; // leere Doppelzeile (nicht besetzt)
      m = teil.match(/^\s{2,}(\S.*?)\s*$/);
      if (m && aktuell) { aktuell.spieler.push(m[1].trim()); }
      return aktuell;
    };
    aktuellA = sp(L, "heim", aktuellA);
    aktuellB = sp(R, "gast", aktuellB);
  }
  aufstellung.heim = aufstellung.heim.filter(Boolean);
  aufstellung.gast = aufstellung.gast.filter(Boolean);

  // Einzel und Doppel
  const { partien, nichtGespielt, unbekannt } = tabelleLesen(zeilen, tabKopf);
  if (unbekannt.length) meldungen.push(`Unlesbare Zeilen in der Tabelle: ${unbekannt.slice(0, 3).join(" | ")}`);

  const summen = (muster) => { const m = zeilen.map((z) => z.match(muster)).find(Boolean); return m ? [Number(m[1]), Number(m[2])] : null; };
  const ball = summen(/\bBall\s+(\d+)\s*:\s*(\d+)/);
  const satzSumme = summen(/\bSatz\s+(\d+)\s*:\s*(\d+)/);
  const punkt = summen(/\bPunkt\s+(\d+)\s*:\s*(\d+)/);

  const { eigene, geprueft, meldung } = summenPruefen(partien, punkt, satzSumme, ball);
  if (meldung) meldungen.push(meldung);

  // Kampflos: eine Mannschaft ist nicht angetreten, es gibt keine Spiele
  const kampflosSeite = partien.length > 0 ? null
    : aufstellung.heim.some((n) => /^Kampflos/i.test(n)) ? "heim"
    : aufstellung.gast.some((n) => /^Kampflos/i.test(n)) ? "gast" : null;
  if (partien.length === 0 && !kampflosSeite) meldungen.push("Keine Spiele gefunden.");

  return {
    ok: partien.length > 0 || Boolean(kampflosSeite),
    geprueft: geprueft && (partien.length > 0 || Boolean(kampflosSeite)),
    meldungen,
    bogen: {
      kampflos: kampflosSeite,
      spielnummer, datum, spielzeit: sbSpielzeitAusDatum(datum),
      runde: Number(mm) >= 7 ? 1 : 2,
      beginn, ende, klasse, ort, system,
      heim, gast,
      punkte_heim: punkt ? punkt[0] : eigene.punkt[0], punkte_gast: punkt ? punkt[1] : eigene.punkt[1],
      saetze_heim: satzSumme ? satzSumme[0] : eigene.satz[0], saetze_gast: satzSumme ? satzSumme[1] : eigene.satz[1],
      baelle_heim: ball ? ball[0] : eigene.ball[0], baelle_gast: ball ? ball[1] : eigene.ball[1],
      aufstellung, doppel, partien, nicht_gespielt: nichtGespielt,
    },
  };
}




const PDFJS_BASIS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
let pdfJsVersprechen = null;

// Der PDF-Leser wird erst geladen, wenn tatsächlich ein Bogen hochgeladen wird
function pdfJsLaden() {
  if (pdfJsVersprechen) return pdfJsVersprechen;
  pdfJsVersprechen = new Promise((ok, fehl) => {
    if (window.pdfjsLib) return ok(window.pdfjsLib);
    const skript = document.createElement("script");
    skript.src = PDFJS_BASIS + "pdf.min.js";
    skript.async = true;
    skript.onload = () => {
      const lib = window.pdfjsLib;
      if (!lib) { pdfJsVersprechen = null; return fehl(new Error("Der PDF-Leser ist nicht verfügbar.")); }
      // Der Hintergrundprozess liegt auf einer fremden Adresse und wird deshalb über einen kleinen Umweg gestartet
      const blob = new Blob([`importScripts("${PDFJS_BASIS}pdf.worker.min.js");`], { type: "text/javascript" });
      lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
      ok(lib);
    };
    skript.onerror = () => { pdfJsVersprechen = null; fehl(new Error("Der PDF-Leser konnte nicht geladen werden — bitte die Internetverbindung prüfen.")); };
    document.head.appendChild(skript);
  });
  return pdfJsVersprechen;
}

async function pdfZeilenLesen(datei) {
  const lib = await pdfJsLaden();
  const puffer = await datei.arrayBuffer();
  const doc = await lib.getDocument({ data: new Uint8Array(puffer) }).promise;
  let zeilen = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const seite = await doc.getPage(i);
    const inhalt = await seite.getTextContent();
    zeilen = zeilen.concat(zeilenAusPdfItems(inhalt.items), [""]);
  }
  return zeilen;
}

// Kompaktes Speicherformat (gleich wie beim Import aus der ZIP)
function bogenKompakt(b) {
  return {
    v: 1,
    klasse: b.klasse, ort: b.ort, system: b.system, beginn: b.beginn, ende: b.ende,
    saetze: [b.saetze_heim, b.saetze_gast], baelle: [b.baelle_heim, b.baelle_gast],
    kampflos: b.kampflos || undefined,
    umgewertet: b.umgewertet || undefined,
    // Spiel: [Art, Nr Heim, Nr Gast, Name Heim, Name Gast, "11:4 11:7", Sätze Heim, Sätze Gast, Punkt Heim, Punkt Gast]
    p: b.partien.map((q) => [q.art === "doppel" ? "D" : "E", q.nr_heim, q.nr_gast, q.heim, q.gast,
      q.saetze.map((x) => x.join(":")).join(" "), q.satz_heim, q.satz_gast, q.pkt_heim, q.pkt_gast]),
  };
}

// Gespeicherter Bogen -> Format der Anzeige "Spielbericht"
function bogenAlsAnzeige(zeile) {
  const d = zeile?.daten ?? {};
  const p = Array.isArray(d.p) ? d.p : [];
  const nummer = (t) => Number(String(t ?? "").replace(/\D/g, ""));
  const aufstellung = (seite) => {
    const m = new Map();
    for (const x of p) {
      if (x[0] !== "E") continue;
      const n = nummer(x[seite === "heim" ? 1 : 2]);
      const name = x[seite === "heim" ? 3 : 4];
      if (n && name && !m.has(n)) m.set(n, name);
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([n, name]) => ({ pos: n, name }));
  };
  const doppel = (seite) => {
    const m = new Map();
    for (const x of p) {
      if (x[0] !== "D") continue;
      const label = x[seite === "heim" ? 1 : 2];
      const name = x[seite === "heim" ? 3 : 4];
      if (label && name && !m.has(label)) m.set(label, name);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([pos, name]) => ({ pos, name }));
  };
  return {
    aufstellung: { heim: aufstellung("heim"), gast: aufstellung("gast") },
    doppel: { heim: doppel("heim"), gast: doppel("gast") },
    spiele: p.map((x) => ({
      nrHeim: x[1], nrGast: x[2], spielerHeim: x[3], spielerGast: x[4],
      saetze: String(x[5] ?? "").split(" ").filter(Boolean),
      satz: `${x[6]}:${x[7]}`,
      gewonnen: x[8] > x[9],
    })),
    summe: {
      punkte: zeile.punkte_heim != null ? `${zeile.punkte_heim}:${zeile.punkte_gast}` : null,
      saetze: Array.isArray(d.saetze) && d.saetze[0] != null ? d.saetze.join(":") : null,
      baelle: Array.isArray(d.baelle) && d.baelle[0] != null ? d.baelle.join(":") : null,
    },
  };
}

// Ordnet die Spielbögen den Spielen des Spielplans zu: erst über die Spielnummer, sonst über Spielzeit,
// Heim- und Gastmannschaft. Jeder Bogen wird nur einem Spiel zugeordnet.
function bogenZuordnung(spiele, boegen) {
  const ergebnis = new Map();
  const frei = new Set(boegen.map((b) => b.id));
  const nr = (t) => String(t ?? "").replace(/\s+/g, "").toUpperCase();
  const zeit = (spiel) => (spiel.datum ? sbSpielzeitAusDatum(String(spiel.datum).slice(0, 10)) : null);
  const tag = (t) => new Date(String(t).slice(0, 10)).getTime();

  for (const s of spiele) {
    if (!s.spielnummer) continue;
    // Hin- und Rückspiel tragen dieselbe Spielnummer — deshalb muss auch die Heimmannschaft stimmen
    const b = boegen.find((x) => frei.has(x.id) && nr(x.spielnummer) === nr(s.spielnummer) && x.spielzeit === zeit(s) && mannschaftPasst(x.heim, s.heimteam));
    if (b) { ergebnis.set(s.id, b); frei.delete(b.id); }
  }
  for (const s of spiele) {
    if (ergebnis.has(s.id)) continue;
    const kandidaten = boegen
      .filter((x) => frei.has(x.id) && x.spielzeit === zeit(s) && mannschaftPasst(x.heim, s.heimteam) && mannschaftPasst(x.gast, s.gastteam))
      .sort((a, b) => Math.abs(tag(a.datum) - tag(s.datum)) - Math.abs(tag(b.datum) - tag(s.datum)));
    if (kandidaten[0]) { ergebnis.set(s.id, kandidaten[0]); frei.delete(kandidaten[0].id); }
  }
  return ergebnis;
}

/* ---------- Ergebnisse ---------- */

function Ergebnisse({ saison, profil }) {
  const [runde, setRunde] = useState("Hinrunde");
  const [spiele, setSpiele] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [aktualisiertLadend, setAktualisiertLadend] = useState(false);
  const [fehler, setFehler] = useState(null);

  const [zuletztAktualisiert, setZuletztAktualisiert] = useState(null);
  const autoSchluessel = saison ? `spielplan-${saison.id}-${runde}` : null;

  // Aufgeklappter Spielbericht: Daten je Spiel, damit einmal Geholtes beim
  // erneuten Aufklappen sofort da ist.
  const [offenerBericht, setOffenerBericht] = useState(null);
  const [berichte, setBerichte] = useState({});
  const [berichtLadendId, setBerichtLadendId] = useState(null);
  const [berichtFehler, setBerichtFehler] = useState({});

  // Hochgeladene bzw. importierte Spielbögen des Verbands (ohne die Einzelspiele; die werden beim Aufklappen geholt)
  const [boegen, setBoegen] = useState([]);
  const [alleSpiele, setAlleSpiele] = useState([]);
  const [bogenDetails, setBogenDetails] = useState({});
  const [upload, setUpload] = useState(null); // { laeuft, zeilen: [{ datei, ok, text }] }
  const [eigenerVerbandsname, setEigenerVerbandsname] = useState(null);
  const darfHochladen = darfMannschaftVerwalten(profil, saison.mannschaft_id);
  const zuordnung = bogenZuordnung(alleSpiele, boegen);

  async function boegenLaden() {
    const [b, sp, m] = await Promise.all([
      supabase.from("spielboegen")
        .select("id, spielzeit, runde, spielnummer, datum, heim, gast, punkte_heim, punkte_gast, pdf_url, pdf_name, quelle")
        .eq("mannschaft_id", String(saison.mannschaft_id)).order("datum"),
      supabase.from("verbands_spiele").select("id, heimteam, gastteam, datum, runde, spielnummer").eq("saison_id", saison.id),
      supabase.from("mannschaften").select("verband_name").eq("id", saison.mannschaft_id).maybeSingle(),
    ]);
    setBoegen(b.data ?? []);
    setAlleSpiele(sp.data ?? []);
    setEigenerVerbandsname(m.data?.verband_name ?? null);
  }

  async function bogenDetailsLaden(bogen) {
    if (bogenDetails[bogen.id]) return;
    const { data } = await supabase.from("spielboegen").select("*").eq("id", bogen.id).maybeSingle();
    if (data) setBogenDetails((alt) => ({ ...alt, [bogen.id]: data }));
  }

  // Eine oder mehrere PDF-Dateien lesen, prüfen und speichern
  async function boegenHochladen(dateien) {
    const liste = Array.from(dateien ?? []);
    if (liste.length === 0) return;
    const zeilen = [];
    setUpload({ laeuft: true, zeilen });
    for (const datei of liste) {
      const melde = (ok, text) => { zeilen.push({ datei: datei.name, ok, text }); setUpload({ laeuft: true, zeilen: [...zeilen] }); };
      try {
        if (!/\.pdf$/i.test(datei.name) && datei.type !== "application/pdf") { melde(false, "Das ist keine PDF-Datei."); continue; }
        if (datei.size > 5 * 1024 * 1024) { melde(false, "Die Datei ist größer als 5 MB."); continue; }
        const lesen = parseSpielbogen(await pdfZeilenLesen(datei));
        if (!lesen.ok) { melde(false, lesen.fehler || (lesen.meldungen ?? []).join(" ") || "Der Bogen konnte nicht gelesen werden."); continue; }
        if (!lesen.geprueft) { melde(false, `Die Summen stimmen nicht überein, deshalb wurde nichts gespeichert. ${(lesen.meldungen ?? []).join(" ")}`); continue; }
        const b = lesen.bogen;
        const unserName = eigenerVerbandsname || "TTV 97 Kamenz";
        const heimIstUnser = mannschaftPasst(b.heim, unserName);
        const gastIstUnser = mannschaftPasst(b.gast, unserName);
        if (!heimIstUnser && !gastIstUnser) { melde(false, `Der Bogen (${b.heim} – ${b.gast}) gehört nicht zu dieser Mannschaft (${unserName}).`); continue; }

        const mid = String(saison.mannschaft_id);
        const vorhanden = boegen.find((x) => x.spielzeit === b.spielzeit && nrGleich(x.spielnummer, b.spielnummer) && x.heim === b.heim);
        const pfad = `${mid}/${b.spielzeit.replace("/", "-")}/${b.spielnummer.replace(/[^A-Za-z0-9]/g, "")}-${Date.now()}.pdf`;
        const { error: eUp } = await supabase.storage.from("spielboegen").upload(pfad, datei, { contentType: "application/pdf", upsert: false });
        if (eUp) { melde(false, `Die PDF-Datei konnte nicht abgelegt werden: ${eUp.message}`); continue; }
        const { data: { publicUrl } } = supabase.storage.from("spielboegen").getPublicUrl(pfad);

        const { error: eDb } = await supabase.from("spielboegen").upsert({
          mannschaft_id: mid, spielzeit: b.spielzeit, runde: b.runde, spielnummer: b.spielnummer, datum: b.datum,
          heim: b.heim, gast: b.gast,
          punkte_heim: b.kampflos ? null : b.punkte_heim, punkte_gast: b.kampflos ? null : b.punkte_gast,
          daten: bogenKompakt(b), pdf_url: publicUrl, pdf_name: datei.name, quelle: "upload", hochgeladen_von: profil.id,
        }, { onConflict: "mannschaft_id,spielzeit,spielnummer,heim" });
        if (eDb) {
          await supabase.storage.from("spielboegen").remove([pfad]);
          melde(false, `Der Bogen konnte nicht gespeichert werden: ${eDb.message}`);
          continue;
        }
        // Eine früher hochgeladene Datei für dasselbe Spiel wird ersetzt
        const alt = vorhanden?.pdf_url?.split("/spielboegen/")[1];
        if (alt) await supabase.storage.from("spielboegen").remove([decodeURIComponent(alt.split("?")[0])]);
        melde(true, `${b.heim} – ${b.gast}, ${formatDatum(b.datum)}: ${b.kampflos ? "kampflos" : `${b.punkte_heim}:${b.punkte_gast}`}${vorhanden ? " (ersetzt)" : ""}`);
      } catch (e) {
        melde(false, String(e?.message ?? e));
      }
    }
    setUpload({ laeuft: false, zeilen: [...zeilen] });
    setBogenDetails({});
    await boegenLaden();
  }

  async function bogenLoeschen(bogen) {
    if (!window.confirm("Diesen Spielbogen wirklich löschen?")) return;
    const { error } = await supabase.from("spielboegen").delete().eq("id", bogen.id);
    if (error) { setFehler(`Der Bogen konnte nicht gelöscht werden: ${error.message}`); return; }
    const alt = bogen.pdf_url?.split("/spielboegen/")[1];
    if (alt) await supabase.storage.from("spielboegen").remove([decodeURIComponent(alt.split("?")[0])]);
    setOffenerBericht(null);
    setBogenDetails({});
    await boegenLaden();
  }

  async function berichtUmschalten(spiel) {
    if (offenerBericht === spiel.id) return setOffenerBericht(null);
    setOffenerBericht(spiel.id);
    const bogen = zuordnung.get(spiel.id);
    if (bogen) { bogenDetailsLaden(bogen); return; }
    if (berichte[spiel.id] || berichtLadendId === spiel.id) return;

    setBerichtLadendId(spiel.id);
    setBerichtFehler((alt) => ({ ...alt, [spiel.id]: null }));
    const { data, error } = await supabase.functions.invoke("fetch-spielbericht", { body: { spielId: spiel.id } });
    setBerichtLadendId(null);
    if (error || data?.error) {
      // Erst auflösen, dann setzen — in der Updater-Funktion ist kein await erlaubt
      const meldung = await echteFehlermeldung(error, data);
      setBerichtFehler((alt) => ({ ...alt, [spiel.id]: meldung }));
      return;
    }
    setBerichte((alt) => ({ ...alt, [spiel.id]: data.daten }));
  }

  async function laden(still = false) {
    if (!still) setLadend(true);
    const { data } = await supabase.from("verbands_spiele").select("*").eq("saison_id", saison.id).eq("runde", runde).order("datum");
    setSpiele(nachTermin(data));
    setLadend(false);
    boegenLaden();
  }

  async function aktualisieren({ automatisch = false } = {}) {
    if (!automatisch) setFehler(null);
    autoAktualisierungMerken(autoSchluessel);
    setAktualisiertLadend(true);
    const { data, error } = await supabase.functions.invoke("fetch-spielplan", { body: { saisonId: saison.id, runde } });
    setAktualisiertLadend(false);
    setZuletztAktualisiert(letzterAbrufZeitpunkt(autoSchluessel));
    if (error || data?.error) {
      // Beim automatischen Abruf im Hintergrund bewusst still bleiben.
      if (!automatisch) setFehler(await echteFehlermeldung(error, data));
      return;
    }
    laden(true);
  }

  useEffect(() => {
    if (!saison) return;
    let abgebrochen = false;
    setZuletztAktualisiert(letzterAbrufZeitpunkt(autoSchluessel));
    (async () => {
      await laden();
      if (abgebrochen) return;
      if (autoAktualisierungFaellig(autoSchluessel)) aktualisieren({ automatisch: true });
    })();
    return () => { abgebrochen = true; };
  }, [saison, runde]);

  function ergebnisInfo(spiel) {
    // Fehlt das Ergebnis im Spielplan, aber der Spielbogen liegt vor, gilt das Ergebnis aus dem Bogen
    const bogen = zuordnung.get(spiel.id);
    const ergebnisText = spiel.ergebnis || (bogen && bogen.punkte_heim != null ? `${bogen.punkte_heim}:${bogen.punkte_gast}` : null);
    if (!ergebnisText) return { text: "noch nicht gespielt", ton: "offen" };
    const teile = ergebnisText.split(":").map((t) => parseInt(t.trim(), 10));
    if (teile.length !== 2 || teile.some(isNaN)) return { text: ergebnisText, ton: "offen" };
    const [heimPunkte, gastPunkte] = teile;
    const eigenePunkte = spiel.ist_heimspiel ? heimPunkte : gastPunkte;
    const gegnerPunkte = spiel.ist_heimspiel ? gastPunkte : heimPunkte;
    const ton = eigenePunkte > gegnerPunkte ? "sieg" : eigenePunkte < gegnerPunkte ? "niederlage" : "unentschieden";
    return { text: ergebnisText, ton };
  }

  const tonFarben = {
    sieg: { background: "#DDF0EA", color: COLORS.petrol },
    niederlage: { background: "#FBE2DA", color: COLORS.orangeDeep },
    unentschieden: { background: "#F1F1EF", color: "#777" },
    offen: { background: "#F1F1EF", color: "#999" },
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex gap-2">
          {["Hinrunde", "Rückrunde"].map((r) => (
            <button
              key={r}
              onClick={() => setRunde(r)}
              className="px-4 py-1.5 rounded-full text-sm font-semibold transition"
              style={
                runde === r
                  ? { background: COLORS.orange, color: "white" }
                  : { background: "#fff", color: COLORS.anthracite, border: "1px solid #ddd" }
              }
            >
              {r}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-xs text-gray-500">
          <SpieleExportMenu spiele={spiele} mannschaftName="TTV 97 Kamenz" profil={profil} />
          {aktualisiertLadend ? (
            <span>Aktualisiere…</span>
          ) : (
            zuletztAktualisiert && <span>Aktualisiert: {zuletztAktualisiert.toLocaleString("de-DE")}</span>
          )}
          {darfMannschaftVerwalten(profil, saison.mannschaft_id) && (
            <button
              onClick={() => aktualisieren()}
              className="px-3 py-1.5 rounded-md text-white text-xs font-semibold"
              style={{ background: COLORS.orange, opacity: aktualisiertLadend ? 0.6 : 1 }}
              disabled={aktualisiertLadend}
            >
              {aktualisiertLadend ? "Lädt…" : "Jetzt aktualisieren"}
            </button>
          )}
        </div>
      </div>
      {fehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}

      {darfHochladen && (
        <div className="bg-white rounded-lg border p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm font-semibold" style={{ color: COLORS.petrolDark }}>Spielbericht hochladen</p>
            <label
              className="px-3 py-1.5 rounded-md text-white text-xs font-semibold cursor-pointer"
              style={{ background: COLORS.orange, opacity: upload?.laeuft ? 0.6 : 1 }}
            >
              {upload?.laeuft ? "Lese Bögen…" : "PDF auswählen"}
              <input
                type="file"
                accept="application/pdf,.pdf"
                multiple
                className="hidden"
                disabled={Boolean(upload?.laeuft)}
                onChange={(e) => { boegenHochladen(e.target.files); e.target.value = ""; }}
              />
            </label>
          </div>
          <p className="text-xs text-gray-500">
            Den Spielbericht (PDF) vom Verband hier hochladen — mehrere Dateien auf einmal sind möglich. Die App liest Aufstellung, Spiele und Sätze aus und prüft die Summen.
            Das Spiel wird automatisch zugeordnet; der Bericht erscheint beim Aufklappen des Spiels.
          </p>
          {upload && upload.zeilen.length > 0 && (
            <div className="text-xs space-y-0.5">
              {upload.zeilen.map((z, i) => (
                <p key={i} style={{ color: z.ok ? COLORS.petrol : COLORS.orangeDeep }}>
                  {z.ok ? "✓" : "✗"} {z.datei}: {z.text}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {ladend ? (
        <Leerzustand text="Lade Ergebnisse…" />
      ) : spiele.length === 0 ? (
        <Leerzustand text={`Noch keine Spiele für die ${runde} hinterlegt.`} />
      ) : (
        <div className="bg-white rounded-lg border divide-y">
          {spiele.map((s) => {
            const info = ergebnisInfo(s);
            const bogen = zuordnung.get(s.id);
            const gespielt = (info.ton !== "offen" && Boolean(s.bericht_url)) || Boolean(bogen);
            const offen = offenerBericht === s.id;
            return (
              <div key={s.id}>
              <div
                className={`flex items-center gap-4 p-4 ${gespielt ? "cursor-pointer hover:bg-gray-50" : ""}`}
                onClick={gespielt ? () => berichtUmschalten(s) : undefined}
              >
                <div className="flex-1">
                  <p className="font-medium text-sm" style={{ color: COLORS.anthracite }}>
                    {s.heimteam} <span className="text-gray-400 font-normal">vs</span> {s.gastteam}
                  </p>
                  <p className="text-xs text-gray-400">
                    {wochentagLang(effektivesSpielDatum(s))}, {formatDatum(effektivesSpielDatum(s))}
                    {uhrzeit(effektivesSpielDatum(s)) && ` · ${uhrzeit(effektivesSpielDatum(s))}`}
                    {" · "}{s.ist_heimspiel ? "Heimspiel" : "Auswärts"}
                    {s.verlegt && (
                      <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold" style={{ background: COLORS.konfliktHell, color: COLORS.konfliktDunkel }}>
                        {s.verlegt_auf ? "verlegt" : "verlegt · Termin offen"}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {info.ton === "offen" && effektivesSpielDatum(s) && !spielGesperrt(s) && (
                    <span onClick={(e) => e.stopPropagation()}>
                      <KalenderExportMenu ereignis={spielAlsTermin(s, "TTV 97 Kamenz")} />
                    </span>
                  )}
                  <span className="text-sm font-bold px-3 py-1.5 rounded-md" style={tonFarben[info.ton]}>
                    {info.text}
                  </span>
                  {gespielt && (
                    <ChevronDown
                      size={16}
                      className="text-gray-400 transition-transform"
                      style={{ transform: offen ? "rotate(180deg)" : "none" }}
                    />
                  )}
                </div>
              </div>

              {offen && (
                <div className="px-4 pb-4 -mt-1">
                  {bogen ? (
                    bogenDetails[bogen.id] ? (
                      <SpielbogenAnsicht
                        bogen={bogenDetails[bogen.id]}
                        spiel={s}
                        darfLoeschen={darfHochladen}
                        onLoeschen={() => bogenLoeschen(bogen)}
                      />
                    ) : (
                      <p className="text-xs text-gray-400">Lade Spielbericht…</p>
                    )
                  ) : berichtLadendId === s.id ? (
                    <p className="text-xs text-gray-400">Lade Spielbericht…</p>
                  ) : berichtFehler[s.id] ? (
                    <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{berichtFehler[s.id]}</p>
                  ) : berichte[s.id] ? (
                    <Spielbericht daten={berichte[s.id]} spiel={s} />
                  ) : null}
                  {!bogen && s.bericht_url && (
                    <a
                      href={s.bericht_url}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-xs underline inline-block mt-3"
                      style={{ color: COLORS.petrol }}
                    >
                      Kompletten Bericht beim Verband öffnen
                    </a>
                  )}
                </div>
              )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function nrGleich(a, b) {
  const n = (t) => String(t ?? "").replace(/\s+/g, "").toUpperCase();
  return n(a) === n(b);
}

// Kopfzeile mit den Eckdaten des Bogens, darunter dieselbe Anzeige wie beim Bericht vom Verband
function SpielbogenAnsicht({ bogen, spiel, darfLoeschen, onLoeschen }) {
  const d = bogen.daten ?? {};
  const zeit = d.beginn ? `${d.beginn}${d.ende ? `–${d.ende}` : ""} Uhr` : null;
  const eckdaten = [
    bogen.spielnummer ? `Spielnummer ${bogen.spielnummer}` : null,
    bogen.datum ? formatDatum(bogen.datum) : null,
    zeit,
    d.ort,
    d.system,
  ].filter(Boolean).join(" · ");
  const kampflosText = d.kampflos
    ? `Das Spiel wurde kampflos gewertet (${d.kampflos === "heim" ? bogen.heim : bogen.gast} ist nicht angetreten).`
    : null;
  const umwertung = d.umgewertet
    ? `Das Spielergebnis wurde umgewertet${d.umgewertet.punkte ? `: ${d.umgewertet.punkte.join(":")}${d.umgewertet.saetze ? ` (${d.umgewertet.saetze.join(":")} Sätze)` : ""}` : ""}.`
    : null;
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-gray-500">{eckdaten}</p>
      {kampflosText && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{kampflosText}</p>}
      {umwertung && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{umwertung}</p>}
      {Array.isArray(d.p) && d.p.length > 0 && <Spielbericht daten={bogenAlsAnzeige(bogen)} spiel={spiel} />}
      <div className="flex items-center gap-4 flex-wrap">
        {bogen.pdf_url && (
          <a
            href={bogen.pdf_url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-xs underline inline-flex items-center gap-1"
            style={{ color: COLORS.petrol }}
          >
            <FileText size={12} /> Spielbogen als PDF öffnen
          </a>
        )}
        {darfLoeschen && (
          <button
            onClick={(e) => { e.stopPropagation(); onLoeschen(); }}
            className="text-xs underline"
            style={{ color: COLORS.orangeDeep }}
          >
            Bogen löschen
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- Spielbericht ----------
   Zeigt Aufstellung und alle Einzel-/Doppelergebnisse aus dem Verbandsbericht.
   Aus Sicht der eigenen Mannschaft: bei Auswärtsspielen ist "Mannschaft A" der
   Gegner, deshalb wird die Zuordnung über ist_heimspiel gedreht. */
function Spielbericht({ daten, spiel }) {
  if (!daten) return null;
  const heim = spiel.ist_heimspiel;

  // "A" ist im Bericht immer die Heimmannschaft
  const unsereAufstellung = heim ? daten.aufstellung?.heim : daten.aufstellung?.gast;
  const gegnerAufstellung = heim ? daten.aufstellung?.gast : daten.aufstellung?.heim;
  const unsereDoppel = heim ? daten.doppel?.heim : daten.doppel?.gast;
  const gegnerDoppel = heim ? daten.doppel?.gast : daten.doppel?.heim;

  const doppel = (daten.spiele ?? []).filter((p) => p.nrHeim?.startsWith("D"));
  const einzel = (daten.spiele ?? []).filter((p) => p.nrHeim?.startsWith("E"));

  function Zeile({ partie }) {
    // "gewonnen" bezieht sich im Bericht immer auf die Heimmannschaft
    const unsGewonnen = heim ? partie.gewonnen : !partie.gewonnen;
    const linkeName = heim ? partie.spielerHeim : partie.spielerGast;
    const rechteName = heim ? partie.spielerGast : partie.spielerHeim;
    const drehen = (stand) => (heim ? stand : String(stand).split(":").reverse().join(":"));
    const satz = drehen(partie.satz);
    const saetze = partie.saetze.map(drehen);

    return (
      <div
        className="grid items-baseline gap-x-2 py-1.5 border-b last:border-b-0 text-xs"
        style={{ gridTemplateColumns: "1.75rem minmax(0,1fr) 1.25rem minmax(0,1fr) auto 2.25rem" }}
      >
        <span className="font-semibold" style={{ color: COLORS.petrol }}>
          {heim ? partie.nrHeim : partie.nrGast}
        </span>
        <span className="truncate" style={{ fontWeight: unsGewonnen ? 600 : 400 }}>
          {linkeName || "—"}
        </span>
        <span className="text-gray-300 text-center">vs</span>
        <span className="truncate text-gray-600">{rechteName || "—"}</span>
        {/* Feste Breite, damit die "vs"-Spalte in allen Zeilen an derselben Stelle
            steht — sonst richtet sich jede Zeile nach ihren eigenen Satzergebnissen.
            Auf schmalen Geräten ausgeblendet, dann fällt die Spalte auf null zusammen. */}
        <span className="hidden sm:block sm:w-44 text-gray-400 text-right tabular-nums whitespace-nowrap">
          {saetze.join("  ")}
        </span>
        <span
          className="text-right font-bold tabular-nums"
          style={{ color: unsGewonnen ? COLORS.petrol : COLORS.orangeDeep }}
        >
          {satz}
        </span>
      </div>
    );
  }

  function Aufstellung({ titel, spieler, doppelPaare }) {
    if (!spieler || spieler.length === 0) return null;
    return (
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1">{titel}</p>
        {spieler.map((sp) => (
          <p key={sp.pos} className="text-xs truncate">
            <span className="text-gray-400 mr-1.5">{sp.pos}</span>
            {sp.name || "—"}
            {sp.gemeldet && <span className="text-gray-400 ml-1" title="laut Mannschaftsmeldung">*</span>}
          </p>
        ))}
        {doppelPaare?.length > 0 && (
          <div className="mt-1.5">
            {doppelPaare.map((d) => (
              <p key={d.pos} className="text-[11px] text-gray-500 truncate">
                <span className="text-gray-400 mr-1.5">{d.pos}</span>
                {d.name}
              </p>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-gray-50 rounded-md p-3 space-y-3">
      <div className="flex gap-4">
        <Aufstellung titel="Wir" spieler={unsereAufstellung} doppelPaare={unsereDoppel} />
        <Aufstellung titel="Gegner" spieler={gegnerAufstellung} doppelPaare={gegnerDoppel} />
      </div>

      {[...(unsereAufstellung ?? []), ...(gegnerAufstellung ?? [])].some((sp) => sp.gemeldet) && (
        <p className="text-[11px] text-gray-400">
          * Name aus der Mannschaftsmeldung ergänzt — der Verband liefert im Bericht nur Passnummern.
        </p>
      )}

      {daten.ersatz?.length > 0 && (
        <p className="text-[11px] text-gray-500">
          Ersatz: {daten.ersatz.map((e) => `${e.name} (${e.herkunft})`).join(", ")}
        </p>
      )}

      {doppel.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1">Doppel</p>
          {doppel.map((p, i) => <Zeile key={`d${i}`} partie={p} />)}
        </div>
      )}

      {einzel.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1">Einzel</p>
          {einzel.map((p, i) => <Zeile key={`e${i}`} partie={p} />)}
        </div>
      )}

      {daten.summe && (
        <p className="text-[11px] text-gray-500">
          {daten.summe.punkte && <>Punkte {heim ? daten.summe.punkte : daten.summe.punkte.split(":").reverse().join(":")}</>}
          {daten.summe.saetze && <> · Sätze {heim ? daten.summe.saetze : daten.summe.saetze.split(":").reverse().join(":")}</>}
          {daten.summe.baelle && <> · Bälle {heim ? daten.summe.baelle : daten.summe.baelle.split(":").reverse().join(":")}</>}
        </p>
      )}
    </div>
  );
}

function isoZuDatetimeLocal(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function zuIcsDatum(iso) {
  return new Date(iso).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

function ereignisEndeOderPlusEineStunde(e) {
  return e.datum_ende ?? new Date(new Date(e.datum).getTime() + 60 * 60 * 1000).toISOString();
}

function icsHerunterladen(e) {
  icsDateiHerunterladen([e], e.titel);
}

/* ---------- Spiele in den eigenen Kalender ----------
   Aus Verbandsspielen werden Kalendereinträge gebaut: ein Spiel einzeln oder
   die ganze Saison als eine Datei. Verlegte Spiele wandern automatisch auf
   ihren neuen Termin, Spiele ohne Ersatztermin bleiben außen vor. */

function spielAlsTermin(spiel, mannschaftName) {
  const datum = effektivesSpielDatum(spiel);
  const gegner = spiel.ist_heimspiel ? spiel.gastteam : spiel.heimteam;
  return {
    id: `spiel-${spiel.id}`,
    titel: `${mannschaftName ?? "TTV 97 Kamenz"}: ${spiel.ist_heimspiel ? "Heim" : "Auswärts"} gegen ${gegner}`,
    datum,
    // Ein Punktspiel dauert erfahrungsgemäß rund drei Stunden
    datum_ende: new Date(new Date(datum).getTime() + 3 * 60 * 60 * 1000).toISOString(),
    // Anschrift der Sportstätte (Straße, PLZ Ort), damit sich der Kalendereintrag direkt
    // als Navigationsziel öffnen lässt. Solange für das Spiel keine Anschrift vorliegt,
    // bleibt es beim bisherigen Platzhalter.
    ort: spiel.spielort_adresse || (spiel.ist_heimspiel ? "Heimspielstätte" : gegner),
    // Hallenname und Hinweis (z. B. "Bitte Parkplatz … benutzen") stehen in der Beschreibung
    beschreibung: [
      spiel.spielort_name ? `Sportstätte: ${spiel.spielort_name}` : null,
      spiel.spielort_hinweis ? `Hinweis: ${spiel.spielort_hinweis}` : null,
    ].filter(Boolean).join("\n") || null,
  };
}

// In ICS-Dateien müssen Komma, Semikolon, Backslash und Zeilenumbrüche maskiert werden
function icsText(text) {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function icsInhalt(termine) {
  const zeilen = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TTV 97 Kamenz//Mannschafts-App//DE",
  ];
  termine.forEach((t) => {
    zeilen.push(
      "BEGIN:VEVENT",
      `UID:${t.id}@ttv97-kamenz`,
      `DTSTAMP:${zuIcsDatum(new Date().toISOString())}`,
      `DTSTART:${zuIcsDatum(t.datum)}`,
      `DTEND:${zuIcsDatum(t.datum_ende ?? ereignisEndeOderPlusEineStunde(t))}`,
      `SUMMARY:${String(t.titel).replace(/\n/g, " ")}`,
      ...(t.ort ? [`LOCATION:${icsText(t.ort)}`] : []),
      ...(t.beschreibung ? [`DESCRIPTION:${icsText(t.beschreibung)}`] : []),
      "END:VEVENT"
    );
  });
  zeilen.push("END:VCALENDAR");
  return zeilen.join("\r\n");
}

function icsDateiHerunterladen(termine, dateiname) {
  const blob = new Blob([icsInhalt(termine)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${dateiname.replace(/[^\w äöüÄÖÜß-]/g, "")}.ics`;
  link.click();
  URL.revokeObjectURL(url);
}

/* ---------- Dateien herunterladen ----------
   In der als App abgelegten Ansicht führt ein Link mit target="_blank" aus der App
   heraus und landet in einem leeren Fenster. Deshalb holen wir die Datei selbst und
   bieten sie als Download an — die App bleibt dabei im Vordergrund. */
async function dateiHerunterladen(url, name) {
  try {
    const antwort = await fetch(url);
    if (!antwort.ok) throw new Error("Datei nicht erreichbar");
    const blob = await antwort.blob();
    const objektUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objektUrl;
    link.download = name || "anhang.pdf";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objektUrl), 10000);
  } catch {
    // Klappt das nicht, bleibt der direkte Weg über den Browser
    window.location.href = url;
  }
}

// Geburtstag als ganztägigen, jährlich wiederkehrenden Termin
function geburtstagHerunterladen(person) {
  if (!person?.geburtstag) return;
  const geburt = new Date(person.geburtstag);
  const monat = String(geburt.getMonth() + 1).padStart(2, "0");
  const tag = String(geburt.getDate()).padStart(2, "0");
  const jahr = new Date().getFullYear();
  const naechsterTag = new Date(jahr, geburt.getMonth(), geburt.getDate() + 1);

  const inhalt = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TTV 97 Kamenz//Mannschafts-App//DE",
    "BEGIN:VEVENT",
    `UID:geburtstag-${person.id}@ttv97-kamenz`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
    // Ganztägig: nur Datum, keine Uhrzeit
    `DTSTART;VALUE=DATE:${jahr}${monat}${tag}`,
    `DTEND;VALUE=DATE:${naechsterTag.getFullYear()}${String(naechsterTag.getMonth() + 1).padStart(2, "0")}${String(naechsterTag.getDate()).padStart(2, "0")}`,
    "RRULE:FREQ=YEARLY",
    `SUMMARY:${person.vorname} ${person.nachname} hat Geburtstag`,
    `DESCRIPTION:Geboren am ${new Date(person.geburtstag).toLocaleDateString("de-DE")} — aus der TTV 97 Kamenz App`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([inhalt], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Geburtstag ${person.vorname} ${person.nachname}.ics`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function googleKalenderLink(e) {
  const start = zuIcsDatum(e.datum);
  const ende = zuIcsDatum(ereignisEndeOderPlusEineStunde(e));
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: e.titel,
    dates: `${start}/${ende}`,
    ...(e.ort ? { location: e.ort } : {}),
    ...(e.beschreibung ? { details: e.beschreibung } : {}),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function SpieleExportMenu({ spiele, mannschaftName, profil }) {
  const [offen, setOffen] = useState(false);
  const [token, setToken] = useState(profil?.kalender_token ?? null);
  const [erstellt, setErstellt] = useState(false);

  // Nur Spiele mit gültigem Termin — verlegte ohne Ersatztermin bringen im Kalender nichts
  const termine = (spiele ?? [])
    .filter((s) => effektivesSpielDatum(s) && !spielGesperrt(s))
    .map((s) => spielAlsTermin(s, mannschaftName));

  if (termine.length === 0) return null;

  const aboAdresse = token ? `${KALENDER_FEED_BASIS}?token=${token}`.replace(/^https:/, "webcal:") : null;

  async function aboEinrichten() {
    const neuerWert = crypto.randomUUID();
    const { error } = await supabase.from("profiles").update({ kalender_token: neuerWert }).eq("id", profil.id);
    if (error) return;
    setToken(neuerWert);
    setErstellt(true); // der eigentliche Abo-Klick folgt gleich als zweiter Schritt
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOffen((o) => !o)}
        className="text-xs px-3 py-1.5 rounded-md font-semibold border flex items-center gap-1"
        style={{ borderColor: COLORS.petrol, color: COLORS.petrol }}
      >
        <CalendarPlus size={13} /> In meinen Kalender
      </button>
      {offen && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOffen(false)} />
          <div className="absolute right-0 mt-1 bg-white border rounded-md shadow-lg z-40 text-xs w-[280px] overflow-hidden">

            {/* Weg 1: dauerhaftes Abo — Änderungen kommen automatisch nach */}
            <div className="px-3 py-2.5">
              <p className="font-semibold mb-0.5" style={{ color: COLORS.anthracite }}>Dauerhaft abonnieren</p>
              <p className="text-[10px] text-gray-500 mb-2">
                Empfohlen: Verlegungen und neue Termine landen automatisch im Kalender. Die Einträge lassen
                sich dann nicht selbst bearbeiten — daran erkennst du, dass es wirklich ein Abo ist.
              </p>
              {aboAdresse ? (
                <a
                  href={aboAdresse}
                  onClick={() => setOffen(false)}
                  className="inline-block px-3 py-1.5 rounded-md text-white font-semibold"
                  style={{ background: COLORS.orange }}
                >
                  {erstellt ? "Jetzt abonnieren →" : "Abo öffnen"}
                </a>
              ) : (
                <button
                  onClick={aboEinrichten}
                  className="px-3 py-1.5 rounded-md text-white font-semibold"
                  style={{ background: COLORS.orange }}
                >
                  Abo einrichten
                </button>
              )}
            </div>

            {/* Weg 2: einmaliger Export — feste Kopie im eigenen Kalender */}
            <div className="px-3 py-2.5 border-t">
              <p className="font-semibold mb-0.5" style={{ color: COLORS.anthracite }}>Einmalig übernehmen</p>
              <p className="text-[10px] text-gray-500 mb-2">
                Legt eine feste Kopie in deinem Kalender an, die du selbst bearbeiten kannst. Spätere
                Verlegungen musst du dann von Hand nachtragen.
              </p>
              <button
                onClick={() => { icsDateiHerunterladen(termine, "TTV 97 Kamenz Spielplan"); setOffen(false); }}
                className="px-3 py-1.5 rounded-md font-semibold border"
                style={{ borderColor: COLORS.petrol, color: COLORS.petrol }}
              >
                Alle {termine.length} Spiele laden
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function KalenderExportMenu({ ereignis }) {
  const [offen, setOffen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOffen((o) => !o)} className="text-gray-400 hover:text-gray-600" title="Zum eigenen Kalender hinzufügen">
        <CalendarPlus size={16} />
      </button>
      {offen && (
        <div className="absolute right-0 mt-1 bg-white border rounded-md shadow-lg z-10 text-xs whitespace-nowrap overflow-hidden">
          <a
            href={googleKalenderLink(ereignis)}
            target="_blank"
            rel="noreferrer"
            onClick={() => setOffen(false)}
            className="block px-3 py-2 hover:bg-gray-50"
            style={{ color: COLORS.anthracite }}
          >
            Google Kalender
          </a>
          <button
            onClick={() => { icsHerunterladen(ereignis); setOffen(false); }}
            className="block w-full text-left px-3 py-2 hover:bg-gray-50"
            style={{ color: COLORS.anthracite }}
          >
            Apple / Outlook (.ics)
          </button>
        </div>
      )}
    </div>
  );
}

function Kalender({ profil }) {
  const [ereignisse, setEreignisse] = useState([]);
  const [mannschaften, setMannschaften] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [form, setForm] = useState({ titel: "", datum: "", uhrzeit: "", dauerMinuten: 90, dauerMinutenEigen: 60, datumEnde: "", typ: "termin", zeitraum: false, perMail: true, mannschaftId: profil.ist_admin ? "" : (profil.mannschaft_id ?? "") });
  const [anhang, setAnhang] = useState(null);
  const [anhangLadend, setAnhangLadend] = useState(false);
  const anhangFeld = useRef(null);
  const [neuerAnhang, setNeuerAnhang] = useState(null);
  const [anhangEntfernen, setAnhangEntfernen] = useState(false);
  const [bearbeitenLadend, setBearbeitenLadend] = useState(false);
  const [bearbeitenFehler, setBearbeitenFehler] = useState(null);
  const [fehler, setFehler] = useState(null);

  const [bearbeitenId, setBearbeitenId] = useState(null);
  const [bearbeitenForm, setBearbeitenForm] = useState({ titel: "", datum: "", datumEnde: "", typ: "termin", mannschaftId: "" });
  const [offeneArchivJahre, setOffeneArchivJahre] = useState([]);

  async function laden() {
    setLadend(true);
    const [{ data }, { data: m }] = await Promise.all([
      supabase.from("kalender_ereignisse").select("*").order("datum"),
      supabase.from("mannschaften").select("*"),
    ]);
    setEreignisse(data ?? []);
    setMannschaften(sortiereMannschaften(m));
    setLadend(false);
  }

  useEffect(() => { laden(); }, []);

  async function anlegen() {
    setFehler(null);
    if (!form.titel || !form.datum || !form.uhrzeit) return setFehler("Titel, Datum und Uhrzeit sind Pflichtfelder.");
    if (form.zeitraum && !form.datumEnde) return setFehler("Bitte ein Enddatum für den Zeitraum angeben.");

    const effektiveDauerMinuten = form.dauerMinuten === "eigene" ? form.dauerMinutenEigen : form.dauerMinuten;

    const start = new Date(`${form.datum}T${form.uhrzeit}`);
    const ende = form.zeitraum
      ? new Date(form.datumEnde)
      : new Date(start.getTime() + Number(effektiveDauerMinuten) * 60000);

    // Optionales PDF zuerst hochladen, damit die Adresse mit dem Termin gespeichert werden kann
    let anhangUrl = null;
    let anhangName = null;
    if (anhang) {
      setAnhangLadend(true);
      const pfad = `${crypto.randomUUID()}-${anhang.name.replace(/[^\w.\-]/g, "_")}`;
      const { error: ladeFehler } = await supabase.storage
        .from("kalender-anhaenge")
        .upload(pfad, anhang, { contentType: anhang.type || "application/pdf" });
      setAnhangLadend(false);
      if (ladeFehler) return setFehler(`Die Datei konnte nicht hochgeladen werden: ${ladeFehler.message}`);
      const { data: { publicUrl } } = supabase.storage.from("kalender-anhaenge").getPublicUrl(pfad);
      anhangUrl = publicUrl;
      anhangName = anhang.name;
    }

    const { error } = await supabase.from("kalender_ereignisse").insert({
      titel: form.titel,
      datum: start.toISOString(),
      datum_ende: ende.toISOString(),
      typ: form.typ,
      mannschaft_id: form.mannschaftId || null,
      erstellt_von: profil.id,
      anhang_url: anhangUrl,
      anhang_name: anhangName,
    });
    if (error) return setFehler(error.message);
    if (form.perMail) {
      supabase.functions.invoke("notify-kalender-eintrag", {
        body: {
          titel: form.titel,
          datum: start.toISOString(),
          typ: form.typ,
          mannschaftId: form.mannschaftId || null,
          anhangUrl,
          anhangName,
        },
      }); // bewusst nicht awaited
    }
    setAnhang(null);
    if (anhangFeld.current) anhangFeld.current.value = "";
    setForm({ titel: "", datum: "", uhrzeit: "", dauerMinuten: 90, dauerMinutenEigen: 60, datumEnde: "", typ: "termin", zeitraum: false, perMail: true, mannschaftId: profil.ist_admin ? "" : (profil.mannschaft_id ?? "") });
    laden();
  }

  function bearbeitenStarten(e) {
    setBearbeitenId(e.id);
    setBearbeitenForm({
      titel: e.titel,
      datum: isoZuDatetimeLocal(e.datum),
      datumEnde: isoZuDatetimeLocal(e.datum_ende),
      typ: e.typ,
      mannschaftId: e.mannschaft_id ?? "",
      anhangUrl: e.anhang_url ?? null,
      anhangName: e.anhang_name ?? null,
    });
    setNeuerAnhang(null);
    setAnhangEntfernen(false);
    setBearbeitenFehler(null);
  }

  // Die alte Datei aus dem Speicher werfen, damit dort nichts Unbenutztes liegen bleibt
  async function altenAnhangLoeschen(url) {
    if (!url) return;
    const teil = url.split("/kalender-anhaenge/")[1];
    if (teil) await supabase.storage.from("kalender-anhaenge").remove([decodeURIComponent(teil.split("?")[0])]);
  }

  async function bearbeitenSpeichern() {
    if (!bearbeitenForm.titel || !bearbeitenForm.datum) return;
    setBearbeitenFehler(null);

    let anhangUrl = bearbeitenForm.anhangUrl;
    let anhangName = bearbeitenForm.anhangName;

    if (anhangEntfernen && !neuerAnhang) {
      await altenAnhangLoeschen(bearbeitenForm.anhangUrl);
      anhangUrl = null;
      anhangName = null;
    }

    if (neuerAnhang) {
      setBearbeitenLadend(true);
      const pfad = `${crypto.randomUUID()}-${neuerAnhang.name.replace(/[^\w.\-]/g, "_")}`;
      const { error: ladeFehler } = await supabase.storage
        .from("kalender-anhaenge")
        .upload(pfad, neuerAnhang, { contentType: neuerAnhang.type || "application/pdf" });
      setBearbeitenLadend(false);
      if (ladeFehler) return setBearbeitenFehler(`Die Datei konnte nicht hochgeladen werden: ${ladeFehler.message}`);

      // Erst nach erfolgreichem Hochladen die alte Datei entfernen
      await altenAnhangLoeschen(bearbeitenForm.anhangUrl);
      const { data: { publicUrl } } = supabase.storage.from("kalender-anhaenge").getPublicUrl(pfad);
      anhangUrl = publicUrl;
      anhangName = neuerAnhang.name;
    }

    const { error } = await supabase
      .from("kalender_ereignisse")
      .update({
        titel: bearbeitenForm.titel,
        datum: new Date(bearbeitenForm.datum).toISOString(),
        datum_ende: bearbeitenForm.datumEnde ? new Date(bearbeitenForm.datumEnde).toISOString() : null,
        typ: bearbeitenForm.typ,
        mannschaft_id: bearbeitenForm.mannschaftId || null,
        anhang_url: anhangUrl,
        anhang_name: anhangName,
      })
      .eq("id", bearbeitenId);
    if (error) return setBearbeitenFehler(error.message);

    setBearbeitenId(null);
    setNeuerAnhang(null);
    setAnhangEntfernen(false);
    laden();
  }

  const [loeschenBestaetigungId, setLoeschenBestaetigungId] = useState(null);

  async function loeschen(id) {
    if (loeschenBestaetigungId !== id) {
      setLoeschenBestaetigungId(id);
      return;
    }
    setLoeschenBestaetigungId(null);
    // Hängt ein PDF am Termin, wandert es mit in den Papierkorb
    const ereignis = ereignisse.find((e) => e.id === id);
    await altenAnhangLoeschen(ereignis?.anhang_url);
    await supabase.from("kalender_ereignisse").delete().eq("id", id);
    laden();
  }

  const iconFor = { training: Users, spiel: Trophy, lehrgang: GraduationCap, termin: CalendarDays, vereinstreffen: Users, turnier: Trophy };

  // Eine Zeile der Terminliste. Als eigene Funktion, damit sie sowohl für die
  // aktuellen Termine als auch im Jahresarchiv verwendet werden kann.
  const ereignisZeile = (e) => {
            const Icon = iconFor[e.typ] || CalendarDays;

            if (bearbeitenId === e.id) {
              return (
                <div key={e.id} className="p-4 space-y-2">
                  <input
                    value={bearbeitenForm.titel}
                    onChange={(ev) => setBearbeitenForm({ ...bearbeitenForm, titel: ev.target.value })}
                    className="w-full border rounded-md px-3 py-2 text-sm"
                  />
                  <div className="grid sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">Beginn</label>
                      <input
                        type="datetime-local"
                        style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }}
                        value={bearbeitenForm.datum}
                        onChange={(ev) => setBearbeitenForm({ ...bearbeitenForm, datum: ev.target.value })}
                        className="w-full border rounded-md px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">Ende (optional)</label>
                      <input
                        type="datetime-local"
                        style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }}
                        value={bearbeitenForm.datumEnde}
                        onChange={(ev) => setBearbeitenForm({ ...bearbeitenForm, datumEnde: ev.target.value })}
                        className="w-full border rounded-md px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <select
                    value={bearbeitenForm.typ}
                    onChange={(ev) => setBearbeitenForm({ ...bearbeitenForm, typ: ev.target.value })}
                    className="w-full border rounded-md px-3 py-2 text-sm"
                  >
                    <option value="training">Training</option>
                    <option value="spiel">Spiel</option>
                    <option value="lehrgang">Lehrgang</option>
                    <option value="vereinstreffen">Vereinstreffen</option>
                    <option value="turnier">Turnier</option>
                    <option value="termin">Sonstiger Termin</option>
                  </select>
                  <select
                    value={bearbeitenForm.mannschaftId}
                    onChange={(ev) => setBearbeitenForm({ ...bearbeitenForm, mannschaftId: ev.target.value })}
                    className="w-full border rounded-md px-3 py-2 text-sm"
                  >
                    <option value="">Alle Mannschaften</option>
                    {mannschaften.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <div className="border-t pt-3">
                    <label className="block text-xs text-gray-400 mb-1">PDF-Anhang</label>
                    {bearbeitenForm.anhangUrl && !neuerAnhang && !anhangEntfernen && (
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <button
                          onClick={() => dateiHerunterladen(bearbeitenForm.anhangUrl, bearbeitenForm.anhangName)}
                          className="text-xs inline-flex items-center gap-1 font-medium underline"
                          style={{ color: COLORS.petrol }}
                        >
                          <FileText size={12} /> {bearbeitenForm.anhangName ?? "aktuelles PDF"}
                        </button>
                        <button
                          onClick={() => setAnhangEntfernen(true)}
                          className="text-[11px] underline"
                          style={{ color: COLORS.orangeDeep }}
                        >
                          entfernen
                        </button>
                      </div>
                    )}
                    {anhangEntfernen && !neuerAnhang && (
                      <p className="text-[11px] mb-2" style={{ color: COLORS.orangeDeep }}>
                        Wird beim Speichern entfernt.{" "}
                        <button onClick={() => setAnhangEntfernen(false)} className="underline">rückgängig</button>
                      </p>
                    )}
                    <input
                      type="file"
                      accept="application/pdf"
                      onChange={(ev) => setNeuerAnhang(ev.target.files?.[0] ?? null)}
                      className="w-full border rounded-md px-3 py-2 text-sm"
                    />
                    <p className="text-[11px] text-gray-400 mt-1">
                      {bearbeitenForm.anhangUrl
                        ? "Eine neue Datei ersetzt die bisherige — die alte wird dabei gelöscht."
                        : "Optional: PDF zu diesem Termin hinterlegen."}
                    </p>
                    {neuerAnhang && (
                      <p className="text-[11px] mt-1" style={{ color: COLORS.petrol }}>
                        Neu: {neuerAnhang.name} ({Math.round(neuerAnhang.size / 1024)} KB)
                      </p>
                    )}
                  </div>

                  {bearbeitenFehler && (
                    <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{bearbeitenFehler}</p>
                  )}

                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={bearbeitenSpeichern}
                      disabled={bearbeitenLadend}
                      className="px-3 py-1.5 rounded-md text-white text-xs font-semibold"
                      style={{ background: COLORS.orange, opacity: bearbeitenLadend ? 0.6 : 1 }}
                    >
                      {bearbeitenLadend ? "Lade Datei hoch…" : "Speichern"}
                    </button>
                    <button onClick={() => setBearbeitenId(null)} className="px-3 py-1.5 rounded-md text-xs border">
                      Abbrechen
                    </button>
                  </div>
                </div>
              );
            }

            const zeitraum =
              e.datum_ende && new Date(e.datum_ende).toDateString() !== new Date(e.datum).toDateString()
                ? `${formatDatum(e.datum)} – ${formatDatum(e.datum_ende)}`
                : formatDatum(e.datum);
            const mannschaftName = e.mannschaft_id ? mannschaften.find((m) => m.id === e.mannschaft_id)?.name : null;

            return (
              <div key={e.id} className="flex flex-wrap items-start gap-3 p-4">
                <div className="w-10 h-10 rounded-md flex items-center justify-center shrink-0" style={{ background: COLORS.petrolDark }}>
                  <Icon size={18} color="white" />
                </div>
                <div className="flex-1 min-w-[8rem]">
                  <p className="font-medium text-sm" style={{ color: COLORS.anthracite }}>{e.titel}</p>
                  <p className="text-xs text-gray-400">{zeitraum}{mannschaftName ? ` · nur ${mannschaftName}` : ""}</p>
                  {e.anhang_url && (
                    <button
                      onClick={() => dateiHerunterladen(e.anhang_url, e.anhang_name)}
                      className="text-xs mt-1 flex items-start gap-1 font-medium underline text-left"
                      style={{ color: COLORS.petrol }}
                    >
                      <FileText size={12} className="mt-0.5 shrink-0" />
                      <span className="break-all">{e.anhang_name ?? "PDF herunterladen"}</span>
                    </button>
                  )}
                </div>
                {loeschenBestaetigungId === e.id ? (
                  <div className="flex items-center gap-2 shrink-0 ml-auto">
                    <span className="text-xs text-gray-500">Löschen?</span>
                    <button onClick={() => loeschen(e.id)} className="text-xs px-2 py-1 rounded-md text-white" style={{ background: COLORS.orangeDeep }}>
                      Ja
                    </button>
                    <button onClick={() => setLoeschenBestaetigungId(null)} className="text-xs px-2 py-1 rounded-md border">
                      Nein
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 shrink-0 ml-auto">
                    <KalenderExportMenu ereignis={e} />
                    {(darfMannschaftVerwalten(profil, e.mannschaft_id) || (istTeamLeiter(profil) && e.erstellt_von === profil.id)) && (
                      <>
                        <button onClick={() => bearbeitenStarten(e)} className="text-gray-400 hover:text-gray-600">
                          <Pencil size={16} />
                        </button>
                        <button onClick={() => loeschen(e.id)} className="text-gray-400" style={{ color: COLORS.orangeDeep }}>
                          <Trash2 size={16} />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
  };

  // Termine des laufenden Jahres und der Zukunft stehen offen, ältere wandern
  // nach Jahr gruppiert in aufklappbare Abschnitte — sonst wird die Liste mit
  // jeder Saison länger, ohne dass etwas verlorengehen soll.
  // Reihenfolge: zuerst, was ansteht (der nächste Termin ganz oben), danach das
  // Vergangene — das jüngste zuerst. Ein mehrtägiger Termin, der gerade läuft,
  // zählt noch als anstehend.
  const aktuellesJahr = new Date().getFullYear();
  const jetztMs = Date.now();
  const beginnMs = (e) => new Date(e.datum).getTime();
  const endeMs = (e) => new Date(e.datum_ende ?? e.datum).getTime();
  const jahrVon = (e) => new Date(e.datum).getFullYear();
  const kommende = ereignisse.filter((e) => endeMs(e) >= jetztMs).sort((a, b) => beginnMs(a) - beginnMs(b));
  const vergangene = ereignisse.filter((e) => endeMs(e) < jetztMs).sort((a, b) => beginnMs(b) - beginnMs(a));
  const aktuelleVergangene = vergangene.filter((e) => jahrVon(e) >= aktuellesJahr);
  const archiv = vergangene.filter((e) => jahrVon(e) < aktuellesJahr);
  const archivJahre = [...new Set(archiv.map(jahrVon))].sort((a, b) => b - a);



  return (
    <div className="space-y-4">
      {(profil.ist_admin || istTeamLeiter(profil)) && (
        <div className="bg-white rounded-lg border p-4">
          <SectionLabel icon={Plus}>Neuen Termin anlegen</SectionLabel>
          <div className="grid sm:grid-cols-2 gap-2 mb-2">
            <input placeholder="Titel" value={form.titel} onChange={(e) => setForm({ ...form, titel: e.target.value })} className="border rounded-md px-3 py-2 text-sm sm:col-span-2" />

            <div className="min-w-0">
              <label className="block text-xs text-gray-400 mb-1">Datum</label>
              <input type="date" style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }} value={form.datum} onChange={(e) => setForm({ ...form, datum: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
            </div>
            <div className="min-w-0">
              <label className="block text-xs text-gray-400 mb-1">Uhrzeit</label>
              <input type="time" style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }} value={form.uhrzeit} onChange={(e) => setForm({ ...form, uhrzeit: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
            </div>

            {!form.zeitraum && (
              <div>
                <label className="block text-xs text-gray-400 mb-1">Dauer</label>
                <select
                  value={[30, 45, 60, 90, 120, 180, 240, 480].includes(form.dauerMinuten) ? form.dauerMinuten : "eigene"}
                  onChange={(e) => {
                    if (e.target.value === "eigene") {
                      setForm({ ...form, dauerMinuten: "eigene" });
                    } else {
                      setForm({ ...form, dauerMinuten: Number(e.target.value) });
                    }
                  }}
                  className="w-full border rounded-md px-3 py-2 text-sm"
                >
                  <option value={30}>30 Minuten</option>
                  <option value={45}>45 Minuten</option>
                  <option value={60}>1 Stunde</option>
                  <option value={90}>1,5 Stunden</option>
                  <option value={120}>2 Stunden</option>
                  <option value={180}>3 Stunden</option>
                  <option value={240}>4 Stunden</option>
                  <option value={480}>8 Stunden</option>
                  <option value="eigene">Eigene Dauer…</option>
                </select>
                {form.dauerMinuten === "eigene" && (
                  <div className="flex items-center gap-2 mt-2">
                    <input
                      type="number"
                      min={1}
                      placeholder="Stunden"
                      onChange={(e) => setForm((f) => ({ ...f, dauerMinutenEigen: Number(e.target.value) * 60 }))}
                      className="w-full border rounded-md px-3 py-2 text-sm"
                    />
                    <span className="text-xs text-gray-400 shrink-0">Stunden</span>
                  </div>
                )}
              </div>
            )}
            <div>
              <label className="block text-xs text-gray-400 mb-1">Typ</label>
              <select value={form.typ} onChange={(e) => setForm({ ...form, typ: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm">
                <option value="training">Training</option>
                <option value="spiel">Spiel</option>
                <option value="lehrgang">Lehrgang</option>
                <option value="vereinstreffen">Vereinstreffen</option>
                <option value="turnier">Turnier</option>
                <option value="termin">Sonstiger Termin</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Sichtbar für</label>
              {profil.ist_admin || istTeamLeiter(profil) ? (
                <select value={form.mannschaftId} onChange={(e) => setForm({ ...form, mannschaftId: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm">
                  <option value="">Alle Mannschaften</option>
                  {mannschaften.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              ) : (
                <p className="text-sm text-gray-500 border rounded-md px-3 py-2 bg-gray-50">
                  {mannschaften.find((m) => m.id === profil.mannschaft_id)?.name ?? "Nur deine Mannschaft"}
                </p>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm sm:col-span-2 mt-1">
              <input
                type="checkbox"
                checked={form.zeitraum}
                onChange={(e) => setForm({ ...form, zeitraum: e.target.checked, datumEnde: e.target.checked ? form.datumEnde : "" })}
              />
              Zeitraum (geht über mehrere Tage, z. B. ein Lehrgang) — statt Dauer
            </label>

            {form.zeitraum && (
              <div className="sm:col-span-2">
                <label className="block text-xs text-gray-400 mb-1">Ende (Datum & Uhrzeit)</label>
                <input type="datetime-local" style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }} value={form.datumEnde} onChange={(e) => setForm({ ...form, datumEnde: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs text-gray-400 mb-1">PDF anhängen (optional)</label>
              <input
                ref={anhangFeld}
                type="file"
                accept="application/pdf"
                onChange={(e) => setAnhang(e.target.files?.[0] ?? null)}
                className="w-full border rounded-md px-3 py-2 text-sm"
              />
              <p className="text-[11px] text-gray-400 mt-1">
                z. B. eine Ausschreibung oder Anfahrtsbeschreibung. Die Datei kann im Kalender heruntergeladen
                werden und wird der Info-Mail als Anhang beigelegt. Bis 5 MB.
              </p>
              {anhang && (
                <p className="text-[11px] mt-1" style={{ color: COLORS.petrol }}>
                  Ausgewählt: {anhang.name} ({Math.round(anhang.size / 1024)} KB)
                </p>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={form.perMail} onChange={(e) => setForm({ ...form, perMail: e.target.checked })} />
              Alle Spieler per E-Mail über diesen Termin informieren
              <span className="block text-[11px] text-gray-400 font-normal">
                Spieler, die Termin-E-Mails abgeschaltet haben, erhalten keine.
              </span>
            </label>
          </div>
          {fehler && <p className="text-xs mb-2" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
          <button onClick={anlegen} disabled={anhangLadend} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: anhangLadend ? 0.6 : 1 }}>
            {anhangLadend ? "Lade Datei hoch…" : "Termin anlegen"}
          </button>
        </div>
      )}

      {ladend ? (
        <Leerzustand text="Lade Kalender…" />
      ) : ereignisse.length === 0 ? (
        <Leerzustand text="Noch keine Termine eingetragen." />
      ) : (
        <>
          <p className="text-[11px] uppercase tracking-wide text-gray-400 px-1">Anstehend</p>
          {kommende.length > 0 ? (
            <div className="bg-white rounded-lg border divide-y">
              {kommende.map(ereignisZeile)}
            </div>
          ) : (
            <Leerzustand text="Keine anstehenden Termine." />
          )}

          {aktuelleVergangene.length > 0 && (
            <>
              <p className="text-[11px] uppercase tracking-wide text-gray-400 px-1 pt-2">Bereits vorbei · {aktuellesJahr}</p>
              <div className="bg-white rounded-lg border divide-y">
                {aktuelleVergangene.map(ereignisZeile)}
              </div>
            </>
          )}

          {archivJahre.map((jahr) => {
            const desJahres = archiv.filter((e) => jahrVon(e) === jahr);
            const offen = offeneArchivJahre.includes(jahr);
            return (
              <div key={jahr} className="bg-white rounded-lg border overflow-hidden">
                <button
                  onClick={() =>
                    setOffeneArchivJahre((alt) =>
                      alt.includes(jahr) ? alt.filter((x) => x !== jahr) : [...alt, jahr]
                    )
                  }
                  className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-gray-50"
                >
                  <span className="text-sm font-semibold" style={{ color: COLORS.anthracite }}>
                    Jahr {jahr}
                  </span>
                  <span className="flex items-center gap-2 text-xs text-gray-400">
                    {desJahres.length === 1 ? "1 Termin" : `${desJahres.length} Termine`}
                    <ChevronDown
                      size={16}
                      style={{ transform: offen ? "rotate(180deg)" : "none" }}
                    />
                  </span>
                </button>
                {offen && <div className="divide-y border-t">{desJahres.map(ereignisZeile)}</div>}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

/* ---------- Krankmeldung: Fortschritt ----------
   Die Edge Function meldet jeden Arbeitsschritt als eigene Zeile (NDJSON).
   supabase.functions.invoke wartet auf die komplette Antwort, deshalb hier
   direkt per fetch mitlesen. */

async function krankmeldungVerarbeiten(abwesenheitId, onSchritt) {
  const { data: { session } } = await supabase.auth.getSession();
  const antwort = await fetch(`${SUPABASE_URL}/functions/v1/krankmeldung-verarbeiten`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session?.access_token ?? SUPABASE_ANON_KEY}`,
      apikey: SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ abwesenheitId }),
  });
  if (!antwort.body) throw new Error(`Keine Antwort vom Server (${antwort.status})`);

  const leser = antwort.body.getReader();
  const decoder = new TextDecoder();
  let puffer = "";
  let ergebnis = null;
  while (true) {
    const { value, done } = await leser.read();
    if (done) break;
    puffer += decoder.decode(value, { stream: true });
    const zeilen = puffer.split("\n");
    puffer = zeilen.pop() ?? "";
    for (const zeile of zeilen) {
      if (!zeile.trim()) continue;
      let ereignis;
      try { ereignis = JSON.parse(zeile); } catch { continue; }
      if (ereignis.typ === "schritt") onSchritt(ereignis.text);
      if (ereignis.typ === "fertig") ergebnis = ereignis.zusammenfassung ?? "";
      if (ereignis.typ === "fehler") throw new Error(ereignis.text);
    }
  }
  if (ergebnis === null) throw new Error("Die Verarbeitung wurde unterbrochen.");
  return ergebnis;
}

function KrankmeldungFortschritt({ zustand, onSchliessen }) {
  const { schritte, fertig, zusammenfassung, fehler } = zustand;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-lg max-h-[92dvh] overflow-y-auto p-5 space-y-4">
        <div>
          <p className="font-semibold text-sm" style={{ color: COLORS.anthracite }}>Krankmeldung wird verarbeitet</p>
          <p className="text-xs text-gray-500 mt-0.5">
            {fertig ? "Fertig." : "Bitte kurz warten — die Spiele werden angepasst und bei Bedarf Aushilfen angefragt."}
          </p>
        </div>

        <ul className="space-y-2">
          {schritte.map((text, i) => {
            const laeuft = !fertig && !fehler && i === schritte.length - 1;
            return (
              <li key={i} className="flex items-start gap-2 text-sm">
                <span className="mt-0.5 shrink-0" style={{ color: laeuft ? COLORS.orange : COLORS.petrol }}>
                  {laeuft ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                </span>
                <span className={laeuft ? "font-medium" : "text-gray-600"}>{text}</span>
              </li>
            );
          })}
          {schritte.length === 0 && !fehler && (
            <li className="flex items-center gap-2 text-sm text-gray-500">
              <Loader2 size={15} className="animate-spin" /> Wird gestartet…
            </li>
          )}
        </ul>

        {fertig && zusammenfassung && (
          <div className="text-xs rounded-md p-3 whitespace-pre-line" style={{ background: "#E4F2EE", color: COLORS.petrol }}>
            {zusammenfassung}
          </div>
        )}
        {fehler && (
          <div className="text-xs rounded-md p-3" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
            Die Krankmeldung ist gespeichert, aber die Spiele konnten nicht vollständig angepasst werden: {fehler}
          </div>
        )}

        {(fertig || fehler) && (
          <button onClick={onSchliessen} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange }}>
            Schließen
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- Kader ---------- */

function Kader({ saison, profil }) {
  const [spieler, setSpieler] = useState([]);
  const [info, setInfo] = useState(null);
  const [ladend, setLadend] = useState(true);
  const [aktualisiertLadend, setAktualisiertLadend] = useState(false);
  const [status, setStatus] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [abwesenheiten, setAbwesenheiten] = useState([]);
  const [abwesenheitFuerId, setAbwesenheitFuerId] = useState(null); // offenes Formular
  const [abwForm, setAbwForm] = useState({ von: "", bis: "", grund: "urlaub", notiz: "" });
  const [abwSpeichert, setAbwSpeichert] = useState(false); // verhindert doppeltes Eintragen
  const [krankFortschritt, setKrankFortschritt] = useState(null); // { schritte, fertig, zusammenfassung, fehler }

  async function abwesenheitenLaden() {
    const { data } = await supabase
      .from("abwesenheiten")
      .select("*")
      .gte("bis", tagesSchluessel(new Date()))
      .order("von");
    setAbwesenheiten(data ?? []);
  }

  async function abwesenheitSpeichern(spielerId) {
    setFehler(null);
    if (!abwForm.von || !abwForm.bis) return setFehler("Bitte Anfang und Ende angeben.");
    if (abwForm.bis < abwForm.von) return setFehler("Das Ende darf nicht vor dem Anfang liegen.");
    if (abwSpeichert) return;
    setAbwSpeichert(true);

    const { data: neu, error } = await supabase.from("abwesenheiten").insert({
      spieler_id: spielerId,
      von: abwForm.von,
      bis: abwForm.bis,
      grund: abwForm.grund,
      notiz: abwForm.notiz.trim() || null,
      erstellt_von: profil.id,
    }).select("id").single();
    if (error) {
      setAbwSpeichert(false);
      return setFehler(error.message);
    }

    // Bei einer Krankmeldung übernimmt die Edge Function den Rest: Rückmeldungen
    // auf "krank", Aushilfen austragen und bei Spielermangel neu anfragen. Das läuft
    // mit Service-Rechten, weil ein Spieler selbst keine fremden Mannschaften
    // anfragen darf.
    if (abwForm.grund === "krank" && neu?.id) {
      setKrankFortschritt({ schritte: [], fertig: false, zusammenfassung: null, fehler: null });
      try {
        const zusammenfassung = await krankmeldungVerarbeiten(neu.id, (text) =>
          setKrankFortschritt((z) => ({ ...z, schritte: [...z.schritte, text] }))
        );
        setKrankFortschritt((z) => ({ ...z, fertig: true, zusammenfassung }));
      } catch (e) {
        setKrankFortschritt((z) => ({ ...z, fehler: e.message }));
      }
    }
    setAbwSpeichert(false);
    setAbwesenheitFuerId(null);
    setAbwForm({ von: "", bis: "", grund: "urlaub", notiz: "" });
    abwesenheitenLaden();
  }

  async function abwesenheitLoeschen(id) {
    const { error } = await supabase.from("abwesenheiten").delete().eq("id", id);
    if (error) return setFehler(error.message);
    abwesenheitenLaden();
  }

  async function laden() {
    setLadend(true);
    abwesenheitenLaden();
    const spielerQuery = saison.mannschaft_id
      ? supabase.from("profiles").select("*").eq("mannschaft_id", saison.mannschaft_id).order("nachname")
      : supabase.from("profiles").select("*").order("nachname");
    const [{ data: spielerDaten }, { data: infoDaten }] = await Promise.all([
      spielerQuery,
      supabase.from("mannschaft_info").select("*").eq("saison_id", saison.id).maybeSingle(),
    ]);
    setSpieler(spielerDaten ?? []);
    setInfo(infoDaten ?? null);
    setLadend(false);
  }

  useEffect(() => { setStatus(null); setFehler(null); if (saison) laden(); }, [saison]);

  async function aktualisieren() {
    setFehler(null);
    setStatus(null);
    setAktualisiertLadend(true);
    const { data, error } = await supabase.functions.invoke("fetch-mannschaft", { body: { saisonId: saison.id } });
    setAktualisiertLadend(false);
    if (error || data?.error) {
      setFehler(await echteFehlermeldung(error, data));
      return;
    }
    setStatus(abrufStatus(data));
    laden();
  }

  if (ladend) return <Leerzustand text="Lade Kader…" />;

  const fortschrittFenster = krankFortschritt && (
    <KrankmeldungFortschritt zustand={krankFortschritt} onSchliessen={() => setKrankFortschritt(null)} />
  );

  return (
    <div className="space-y-4">
      {fortschrittFenster}
      <div className="bg-white rounded-lg border p-5">
        <div className="flex items-center justify-between mb-3">
          <SectionLabel icon={Users}>Mannschafts-Infos (Verband)</SectionLabel>
          {darfMannschaftVerwalten(profil, saison.mannschaft_id) && (
            <button onClick={aktualisieren} className="text-xs px-3 py-1 rounded-md text-white font-semibold" style={{ background: COLORS.orange, opacity: aktualisiertLadend ? 0.6 : 1 }} disabled={aktualisiertLadend}>
              {aktualisiertLadend ? "Lädt…" : "Jetzt aktualisieren"}
            </button>
          )}
        </div>
        {fehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
        {info ? (
          <>
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <div><span className="text-gray-400 text-xs block">Mannschaftsführer</span>{info.mannschaftsfuehrer ?? "–"}</div>
              <div><span className="text-gray-400 text-xs block">Vertretung</span>{info.vertretung ?? "–"}</div>
              <div><span className="text-gray-400 text-xs block">Sportstätte</span>{info.sportstaette ?? "–"}</div>
              <div><span className="text-gray-400 text-xs block">Spieltag</span>{info.spieltag ?? "–"}</div>
            </div>
            {info.aufstellung_freigegeben && info.spieler && info.spieler.length > 0 ? (
              <div className="mt-4">
                <p className="text-xs text-gray-400 mb-2">Offizielle Aufstellung laut Verband:</p>
                <div className="divide-y border rounded-md">
                  {info.spieler.map((sp, i) => (
                    <div key={i} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="text-gray-400 w-6">{sp.position}.</span>
                      <span className="flex-1">{sp.name}</span>
                      {sp.lpz && <span className="text-xs text-gray-400">LPZ {sp.lpz}</span>}
                    </div>
                  ))}
                </div>
              </div>
            ) : !info.aufstellung_freigegeben ? (
              <div className="flex items-start gap-2 p-3 rounded-md text-sm mt-4" style={{ background: "#F1F1EF", color: "#777" }}>
                <HelpCircle size={16} className="mt-0.5 shrink-0" />
                Der Verband hat die Aufstellungsliste für diese Saison noch nicht freigegeben. Bis dahin gilt die intern gepflegte Liste unten.
              </div>
            ) : null}
          </>
        ) : (
          <Leerzustand text={profil.ist_admin ? 'Noch keine Mannschafts-Infos hinterlegt — oben auf "Jetzt aktualisieren" klicken.' : "Noch keine Mannschafts-Infos hinterlegt."} />
        )}
      </div>

      {spieler.length === 0 ? (
        <Leerzustand text="Noch keine Spieler angelegt." />
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {spieler.map((s) => (
            <div key={s.id} className="bg-white rounded-lg border p-4 flex items-start gap-3">
              <Avatar person={s} groesse={40} />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm" style={{ color: COLORS.anthracite }}>{s.vorname} {s.nachname}</p>
                <p className="text-xs" style={{ color: s.rang === "Mannschaftsführer" ? COLORS.orange : "#999" }}>{s.rang}</p>
                {s.kontakt_sichtbar && (
                  <div className="text-xs text-gray-400 mt-1">
                    {s.telefon_handy && <div>📱 {s.telefon_handy}</div>}
                    {s.telefon_festnetz && <div>☎️ {s.telefon_festnetz}</div>}
                    <div className="break-all">✉️ {s.email}</div>
                  </div>
                )}
                {s.geburtstag && (
                  <button
                    onClick={() => geburtstagHerunterladen(s)}
                    className="text-xs mt-2 inline-flex items-center gap-1 font-medium underline"
                    style={{ color: COLORS.petrol }}
                    title="Jährlich wiederkehrenden Termin in den eigenen Kalender legen"
                  >
                    <Cake size={12} /> Geburtstag in meinen Kalender
                  </button>
                )}

                {/* Laufende und kommende Ausfälle */}
                {abwesenheiten.filter((a) => a.spieler_id === s.id).map((a) => {
                  const stil = ABWESENHEIT_STIL[a.grund] ?? ABWESENHEIT_STIL.sonstiges;
                  const darfAendern = a.spieler_id === profil.id || profil.ist_admin || istTeamLeiter(profil);
                  return (
                    <div key={a.id} className="flex items-center gap-2 mt-2 text-xs">
                      <span className="px-1.5 py-0.5 rounded font-semibold" style={stil}>{stil.kuerzel}</span>
                      <span className="text-gray-500">{formatDatum(a.von)} – {formatDatum(a.bis)}</span>
                      {a.notiz && <span className="text-gray-400 truncate">{a.notiz}</span>}
                      {darfAendern && (
                        <button onClick={() => abwesenheitLoeschen(a.id)} style={{ color: COLORS.orangeDeep }} title="Eintrag entfernen">
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}

                {(s.id === profil.id || profil.ist_admin || istTeamLeiter(profil)) && (
                  abwesenheitFuerId === s.id ? (
                    <div className="mt-2 space-y-2 border-t pt-2">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="min-w-0">
                          <label className="block text-[11px] text-gray-400 mb-1">von</label>
                          <input type="date" value={abwForm.von} onChange={(e) => setAbwForm({ ...abwForm, von: e.target.value })} className="w-full min-w-0 border rounded-md px-2 py-1.5 text-xs bg-white" style={{ WebkitAppearance: "none", borderColor: "#d6d4ce" }} />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-[11px] text-gray-400 mb-1">bis</label>
                          <input type="date" value={abwForm.bis} min={abwForm.von || undefined} onChange={(e) => setAbwForm({ ...abwForm, bis: e.target.value })} className="w-full min-w-0 border rounded-md px-2 py-1.5 text-xs bg-white" style={{ WebkitAppearance: "none", borderColor: "#d6d4ce" }} />
                        </div>
                      </div>
                      <select value={abwForm.grund} onChange={(e) => setAbwForm({ ...abwForm, grund: e.target.value })} className="w-full border rounded-md px-2 py-1.5 text-xs">
                        <option value="urlaub">Urlaub</option>
                        <option value="krank">krank</option>
                        <option value="sonstiges">sonstiges</option>
                      </select>
                      <input
                        value={abwForm.notiz}
                        onChange={(e) => setAbwForm({ ...abwForm, notiz: e.target.value })}
                        placeholder="Notiz (freiwillig)"
                        className="w-full border rounded-md px-2 py-1.5 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => abwesenheitSpeichern(s.id)}
                          disabled={abwSpeichert}
                          className="px-3 py-1.5 rounded-md text-white text-xs font-semibold inline-flex items-center gap-1"
                          style={{ background: COLORS.orange, opacity: abwSpeichert ? 0.6 : 1 }}
                        >
                          {abwSpeichert && <Loader2 size={12} className="animate-spin" />}
                          {abwSpeichert ? "Wird eingetragen…" : "Eintragen"}
                        </button>
                        <button onClick={() => { setAbwesenheitFuerId(null); setFehler(null); }} className="px-3 py-1.5 rounded-md text-xs border">
                          Abbrechen
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => { setAbwesenheitFuerId(s.id); setFehler(null); }}
                      className="text-xs mt-2 inline-flex items-center gap-1 font-medium underline"
                      style={{ color: COLORS.petrol }}
                    >
                      <CalendarClock size={12} /> Ausfall eintragen
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Nachrichten-Generator für Einmalpasswort (WhatsApp/E-Mail) ---------- */

const APP_URL = "https://derkeili.github.io/ttv-kamenz-dashboard/";

function zugangsNachrichtText(vorname, email, passwort, art = "neu") {
  const einleitung =
    art === "reset"
      ? `dein Passwort für die TTV 97 Kamenz App wurde zurückgesetzt. Die neuen Daten haben wir dir auch schon
per E-Mail an ${email} geschickt — hier nochmal zum Nachschauen:`
      : `dein Zugang zur TTV 97 Kamenz App ist bereit. Die Daten haben wir dir auch schon
per E-Mail an ${email} geschickt — hier nochmal zum Nachschauen:`;

  return `Hallo ${vorname},

${einleitung}

E-Mail: ${email}
${art === "reset" ? "Neues Passwort" : "Einmalpasswort"}: ${passwort}

Anmelden hier: ${APP_URL}
Beim nächsten Login wirst du gebeten, dir ein eigenes Passwort zu vergeben.

Tipp: Du kannst dir die App wie eine normale App aufs Handy legen:
– iPhone: Seite in Safari öffnen → Teilen-Symbol → "Zum Home-Bildschirm"
– Android: Seite in Chrome öffnen → Menü (⋮) → "Zum Startbildschirm hinzufügen"

Sportliche Grüße
TTV 97 Kamenz e.V.`;
}

function ZugangsNachricht({ vorname, email, passwort, onAbschliessen, art = "neu" }) {
  const [kopiert, setKopiert] = useState(false);
  const text = zugangsNachrichtText(vorname, email, passwort, art);

  function kopieren() {
    navigator.clipboard?.writeText(text);
    setKopiert(true);
    setTimeout(() => setKopiert(false), 2000);
  }

  return (
    <div className="mt-4 p-3 rounded-md text-sm" style={{ background: "#DDF0EA", color: COLORS.petrol }}>
      <p className="font-semibold mb-1">
        {art === "reset"
          ? "Passwort zurückgesetzt — die neuen Daten sind bereits per E-Mail unterwegs."
          : "Zugang angelegt — die Zugangsdaten sind bereits per E-Mail unterwegs."}
      </p>
      <p className="text-xs mb-3 opacity-90">
        An {email} ist das Passwort automatisch rausgegangen. Du kannst denselben Text zusätzlich über
        WhatsApp oder einen anderen Messenger weitergeben — etwa wenn die E-Mail im Spam landet oder
        jemand seine Adresse selten abruft. Im Text steht, dass die Daten auch per E-Mail gekommen sind.
      </p>
      <p className="mb-2">
        {art === "reset" ? "Neues Passwort" : "Einmalpasswort"}: <strong className="font-mono">{passwort}</strong>
      </p>
      <textarea readOnly value={text} rows={8} className="w-full border rounded-md px-2 py-2 text-xs font-mono bg-white text-gray-700" />
      <div className="flex flex-wrap gap-2 mt-2">
        <button onClick={kopieren} className="text-xs px-3 py-1.5 rounded-md text-white font-semibold" style={{ background: COLORS.orange }}>
          {kopiert ? "Kopiert ✓" : "Text kopieren"}
        </button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noreferrer"
          className="text-xs px-3 py-1.5 rounded-md border font-semibold"
          style={{ color: COLORS.anthracite }}
        >
          In WhatsApp öffnen
        </a>
        <a
          href={`mailto:${email}?subject=${encodeURIComponent("Dein Zugang zur TTV 97 Kamenz App")}&body=${encodeURIComponent(text)}`}
          className="text-xs px-3 py-1.5 rounded-md border font-semibold"
          style={{ color: COLORS.anthracite }}
        >
          Per E-Mail öffnen
        </a>
        {onAbschliessen && (
          <button onClick={onAbschliessen} className="text-xs px-3 py-1.5 rounded-md font-semibold ml-auto" style={{ color: COLORS.petrol, textDecoration: "underline" }}>
            Anlegen abschließen
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- Mannschaftsverwaltung (Teams + Saison-Links, nur Admin) ---------- */

function Mannschaftsverwaltung({ profil, saisons, onSaisonsGeaendert }) {
  const [mannschaften, setMannschaften] = useState([]);
  const [spielerListe, setSpielerListe] = useState([]);
  const [ladend, setLadend] = useState(true);

  const [neueMannschaft, setNeueMannschaft] = useState("");
  const [neueMannschaftVerbandsname, setNeueMannschaftVerbandsname] = useState("");
  const [neueMannschaftBenoetigteSpieler, setNeueMannschaftBenoetigteSpieler] = useState(4);
  const [neueMannschaftStufe, setNeueMannschaftStufe] = useState("");
  const [mannschaftFehler, setMannschaftFehler] = useState(null);
  const [bearbeiteMannschaftId, setBearbeiteMannschaftId] = useState(null);
  const [bearbeiteMannschaftName, setBearbeiteMannschaftName] = useState("");
  const [bearbeiteMannschaftVerbandsname, setBearbeiteMannschaftVerbandsname] = useState("");
  const [bearbeiteMannschaftBenoetigteSpieler, setBearbeiteMannschaftBenoetigteSpieler] = useState(4);
  const [bearbeiteMannschaftStufe, setBearbeiteMannschaftStufe] = useState("");
  const [mannschaftLoeschenBestaetigung, setMannschaftLoeschenBestaetigung] = useState(null);

  const [ausgewaehlteMannschaftId, setAusgewaehlteMannschaftId] = useState(profil.ist_admin ? "" : (profil.mannschaft_id ?? ""));
  const [neueBezeichnung, setNeueBezeichnung] = useState("");
  const [saisonFehler, setSaisonFehler] = useState(null);

  async function ladenAlles() {
    setLadend(true);
    const [{ data: m }, { data: s }] = await Promise.all([
      supabase.from("mannschaften").select("*"),
      supabase.from("profiles").select("*").order("nachname"),
    ]);
    const sortiert = sortiereMannschaften(m);
    if (m) setMannschaften(sortiert);
    if (s) setSpielerListe(s);
    if (profil.ist_admin) setAusgewaehlteMannschaftId((aktuell) => aktuell || sortiert[0]?.id || "");
    setLadend(false);
  }

  useEffect(() => { ladenAlles(); }, []);

  function spielerAnzahl(mannschaftId) {
    return spielerListe.filter((s) => s.mannschaft_id === mannschaftId).length;
  }

  async function mannschaftAnlegen() {
    setMannschaftFehler(null);
    if (!neueMannschaft.trim()) return;
    const { error } = await supabase.from("mannschaften").insert({
      name: neueMannschaft.trim(),
      verband_name: neueMannschaftVerbandsname.trim() || null,
      benoetigte_spieler: Number(neueMannschaftBenoetigteSpieler) || 4,
      hierarchie_stufe: neueMannschaftStufe ? Number(neueMannschaftStufe) : null,
    });
    if (error) return setMannschaftFehler(error.message);
    setNeueMannschaft("");
    setNeueMannschaftVerbandsname("");
    setNeueMannschaftBenoetigteSpieler(4);
    setNeueMannschaftStufe("");
    ladenAlles();
  }

  function mannschaftBearbeitenStarten(m) {
    setBearbeiteMannschaftId(m.id);
    setBearbeiteMannschaftName(m.name);
    setBearbeiteMannschaftVerbandsname(m.verband_name ?? "");
    setBearbeiteMannschaftBenoetigteSpieler(m.benoetigte_spieler ?? 4);
    setBearbeiteMannschaftStufe(m.hierarchie_stufe ?? "");
  }

  async function mannschaftUmbenennen() {
    if (!bearbeiteMannschaftName.trim()) return;
    const { error } = await supabase
      .from("mannschaften")
      .update({
        name: bearbeiteMannschaftName.trim(),
        verband_name: bearbeiteMannschaftVerbandsname.trim() || null,
        benoetigte_spieler: Number(bearbeiteMannschaftBenoetigteSpieler) || 4,
        hierarchie_stufe: bearbeiteMannschaftStufe ? Number(bearbeiteMannschaftStufe) : null,
      })
      .eq("id", bearbeiteMannschaftId);
    if (error) return setMannschaftFehler(error.message);
    setBearbeiteMannschaftId(null);
    ladenAlles();
  }

  async function mannschaftLoeschen(m) {
    setMannschaftFehler(null);
    if (spielerAnzahl(m.id) > 0) {
      return setMannschaftFehler(`"${m.name}" hat noch ${spielerAnzahl(m.id)} zugeordnete Spieler — bitte diese zuerst einem anderen Team zuordnen oder löschen.`);
    }
    if (mannschaftLoeschenBestaetigung !== m.id) {
      setMannschaftLoeschenBestaetigung(m.id);
      return;
    }
    setMannschaftLoeschenBestaetigung(null);
    const { error } = await supabase.from("mannschaften").delete().eq("id", m.id);
    if (error) return setMannschaftFehler("Löschen nicht möglich: " + error.message);
    ladenAlles();
  }

  async function updateSaisonField(id, field, value) {
    onSaisonsGeaendert((prev) => prev.map((s) => (s.id === id ? { ...s, [field]: value } : s)));
    await supabase.from("saisons").update({ [field]: value }).eq("id", id);
  }

  async function saisonMannschaftZuordnen(saisonId) {
    if (!ausgewaehlteMannschaftId) return;
    await supabase.from("saisons").update({ mannschaft_id: ausgewaehlteMannschaftId }).eq("id", saisonId);
    const { data: alle } = await supabase.from("saisons").select("*").order("erstellt_am", { ascending: false });
    onSaisonsGeaendert(alle ?? []);
  }

  async function neueSaisonAnlegen() {
    setSaisonFehler(null);
    if (!neueBezeichnung.trim()) return;
    if (!ausgewaehlteMannschaftId) return setSaisonFehler("Bitte zuerst eine Mannschaft auswählen.");
    await supabase.from("saisons").update({ aktiv: false }).eq("mannschaft_id", ausgewaehlteMannschaftId);
    const { error } = await supabase.from("saisons").insert({ bezeichnung: neueBezeichnung, aktiv: true, mannschaft_id: ausgewaehlteMannschaftId });
    if (error) return setSaisonFehler(error.message);
    setNeueBezeichnung("");
    const { data: alle } = await supabase.from("saisons").select("*").order("erstellt_am", { ascending: false });
    onSaisonsGeaendert(alle ?? []);
  }

  const linkFelder = [
    { key: "tabellen_url", label: "Tabellen-Link", hinweis: "Tabelle → Aktuelle Tabelle" },
    { key: "mannschaft_url", label: "Mannschafts-Link (Aufstellung)", hinweis: "Mannschaften → eure Mannschaft" },
    { key: "spielplan_hinrunde_url", label: "Spielplan-Link Hinrunde", hinweis: "Spielplan → Vorrunde" },
    { key: "spielplan_rueckrunde_url", label: "Spielplan-Link Rückrunde", hinweis: "Spielplan → Rückrunde" },
    { key: "liga_mannschaften_url", label: "Mannschaften-Link der Liga", hinweis: "Mannschaften → Übersicht aller Mannschaften (für die Gegneranalyse)" },
  ];

  const saisonsFuerMannschaft = saisons.filter((s) => s.mannschaft_id === ausgewaehlteMannschaftId);
  const unzugeordneteSaisons = saisons.filter((s) => !s.mannschaft_id);

  if (ladend) return <Leerzustand text="Lade Mannschaften…" />;

  return (
    <div className="space-y-4 max-w-2xl">
      {profil.ist_admin && (
      <div className="bg-white rounded-lg border p-5">
        <SectionLabel icon={Users}>Mannschaften</SectionLabel>
        <div className="space-y-2 mb-3">
          {mannschaften.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-2 py-2 border-b last:border-b-0">
              {bearbeiteMannschaftId === m.id ? (
                <div className="flex-1 space-y-2">
                  <input value={bearbeiteMannschaftName} onChange={(e) => setBearbeiteMannschaftName(e.target.value)} placeholder="Name intern, z. B. 3. Mannschaft" className="w-full border rounded-md px-2 py-1 text-sm" />
                  <input value={bearbeiteMannschaftVerbandsname} onChange={(e) => setBearbeiteMannschaftVerbandsname(e.target.value)} placeholder="Exakter Name beim Verband, z. B. TTV 97 Kamenz 3" className="w-full border rounded-md px-2 py-1 text-sm" />
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Benötigte Spieler pro Spiel</label>
                    <input type="number" min={1} max={10} value={bearbeiteMannschaftBenoetigteSpieler} onChange={(e) => setBearbeiteMannschaftBenoetigteSpieler(e.target.value)} className="w-full border rounded-md px-2 py-1 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Rangstufe (1 = höchste Mannschaft)</label>
                    <input type="number" min={1} max={10} value={bearbeiteMannschaftStufe} onChange={(e) => setBearbeiteMannschaftStufe(e.target.value)} placeholder="z. B. 3 für die 3. Mannschaft" className="w-full border rounded-md px-2 py-1 text-sm" />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={mannschaftUmbenennen} className="text-xs px-2 py-1 rounded-md text-white" style={{ background: COLORS.orange }}>Speichern</button>
                    <button onClick={() => setBearbeiteMannschaftId(null)} className="text-xs px-2 py-1 rounded-md border">Abbrechen</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="text-sm">
                    <span className="font-medium" style={{ color: COLORS.anthracite }}>{m.name}</span>
                    <span className="text-xs text-gray-400 ml-2">{spielerAnzahl(m.id)} Spieler</span>
                    <div className="text-xs text-gray-400">
                      {m.verband_name ? `Verband: ${m.verband_name}` : "Kein Verbands-Name hinterlegt"}
                      {" · "}{m.benoetigte_spieler ?? 4} Spieler pro Spiel benötigt
                      {m.hierarchie_stufe ? ` · Rangstufe ${m.hierarchie_stufe}` : " · keine Rangstufe"}
                    </div>
                  </div>
                  {mannschaftLoeschenBestaetigung === m.id ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs text-gray-500">Wirklich löschen?</span>
                      <button onClick={() => mannschaftLoeschen(m)} className="text-xs px-2 py-1 rounded-md text-white" style={{ background: COLORS.orangeDeep }}>Ja, löschen</button>
                      <button onClick={() => setMannschaftLoeschenBestaetigung(null)} className="text-xs px-2 py-1 rounded-md border">Abbrechen</button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 shrink-0">
                      <button onClick={() => mannschaftBearbeitenStarten(m)} className="text-gray-400 hover:text-gray-600"><Pencil size={15} /></button>
                      <button
                        onClick={() => mannschaftLoeschen(m)}
                        className={spielerAnzahl(m.id) > 0 ? "text-gray-300 cursor-not-allowed" : ""}
                        style={spielerAnzahl(m.id) === 0 ? { color: COLORS.orangeDeep } : {}}
                        title={spielerAnzahl(m.id) > 0 ? "Nur löschbar, wenn keine Spieler zugeordnet sind" : "Löschen"}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
          {mannschaften.length === 0 && <p className="text-sm text-gray-400">Noch keine Mannschaft angelegt.</p>}
        </div>
        {mannschaftFehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{mannschaftFehler}</p>}
        <div className="space-y-2">
          <input value={neueMannschaft} onChange={(e) => setNeueMannschaft(e.target.value)} placeholder="Name intern, z. B. 2. Mannschaft" className="w-full border rounded-md px-3 py-2 text-sm" />
          <input value={neueMannschaftVerbandsname} onChange={(e) => setNeueMannschaftVerbandsname(e.target.value)} placeholder="Exakter Name beim Verband, z. B. TTV 97 Kamenz 2" className="w-full border rounded-md px-3 py-2 text-sm" />
          <div>
            <label className="block text-xs text-gray-400 mb-1">Benötigte Spieler pro Spiel</label>
            <input type="number" min={1} max={10} value={neueMannschaftBenoetigteSpieler} onChange={(e) => setNeueMannschaftBenoetigteSpieler(e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Rangstufe (1 = höchste Mannschaft)</label>
            <input type="number" min={1} max={10} value={neueMannschaftStufe} onChange={(e) => setNeueMannschaftStufe(e.target.value)} placeholder="z. B. 3 für die 3. Mannschaft" className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <button onClick={mannschaftAnlegen} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.petrol }}>Mannschaft anlegen</button>
        </div>
      </div>
      )}

      <div className="bg-white rounded-lg border p-5">
        <SectionLabel icon={CalendarDays}>Saison-Links</SectionLabel>
        {profil.ist_admin ? (
          <select value={ausgewaehlteMannschaftId} onChange={(e) => setAusgewaehlteMannschaftId(e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm mb-4">
            <option value="">Mannschaft wählen…</option>
            {mannschaften.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        ) : (
          <p className="text-sm text-gray-500 mb-4">
            Saison-Links für <strong>{mannschaften.find((m) => m.id === profil.mannschaft_id)?.name}</strong>
          </p>
        )}

        {unzugeordneteSaisons.length > 0 && profil.ist_admin && (
          <div className="mb-4 p-3 border rounded-md">
            <p className="text-xs text-gray-500 mb-2">Nicht zugeordnete Saisons — bitte der oben gewählten Mannschaft zuweisen:</p>
            {unzugeordneteSaisons.map((s) => (
              <div key={s.id} className="flex items-center justify-between text-sm py-1">
                <span>Saison {s.bezeichnung}</span>
                <button
                  onClick={() => saisonMannschaftZuordnen(s.id)}
                  disabled={!ausgewaehlteMannschaftId}
                  className="text-xs px-3 py-1.5 rounded-md text-white font-semibold"
                  style={{ background: COLORS.orange, opacity: ausgewaehlteMannschaftId ? 1 : 0.5 }}
                >
                  Zuordnen
                </button>
              </div>
            ))}
          </div>
        )}

        {ausgewaehlteMannschaftId && (
          <>
            <div className="space-y-4">
              {saisonsFuerMannschaft.map((s) => (
                <div key={s.id} className="border rounded-md p-4" style={s.aktiv ? { borderColor: COLORS.orange } : {}}>
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-semibold text-sm" style={{ color: COLORS.anthracite }}>Saison {s.bezeichnung}</span>
                    {s.aktiv && <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full text-white" style={{ background: COLORS.orange }}>aktiv</span>}
                  </div>
                  <div className="space-y-3">
                    {linkFelder.map((f) => (
                      <div key={f.key}>
                        <label className="block text-xs text-gray-500 mb-1">{f.label} <span className="text-gray-300">({f.hinweis})</span></label>
                        <input defaultValue={s[f.key] ?? ""} onBlur={(e) => updateSaisonField(s.id, f.key, e.target.value)} placeholder="https://bautzen.tischtennislive.de/…" className="w-full border rounded-md px-3 py-2 text-sm" />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {saisonsFuerMannschaft.length === 0 && <Leerzustand text="Noch keine Saison für diese Mannschaft angelegt." />}
            </div>
            {saisonFehler && <p className="text-xs mt-3" style={{ color: COLORS.orangeDeep }}>{saisonFehler}</p>}
            <div className="flex gap-2 mt-4 pt-4 border-t">
              <input value={neueBezeichnung} onChange={(e) => setNeueBezeichnung(e.target.value)} placeholder="z. B. 2027/2028" className="flex-1 border rounded-md px-3 py-2 text-sm" />
              <button onClick={neueSaisonAnlegen} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.petrol }}>Neue Saison anlegen</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- Spielerverwaltung (Spieler, Kontakt-Import, Passwort-Reset — nur Admin) ---------- */

function Spielerverwaltung({ profil }) {
  const [mannschaften, setMannschaften] = useState([]);
  const [spielerListe, setSpielerListe] = useState([]);
  const [kontakte, setKontakte] = useState([]);
  const [form, setForm] = useState({ vorname: "", nachname: "", geburtstag: "", email: "", telefonHandy: "", telefonFestnetz: "", passnummer: "", rang: "Spieler", mannschaftId: profil.ist_admin ? "" : (profil.mannschaft_id ?? "") });
  const [einmalpasswort, setEinmalpasswort] = useState(null);
  const [erstellterSpieler, setErstellterSpieler] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [ladend, setLadend] = useState(false);
  const [bearbeitenKontaktId, setBearbeitenKontaktId] = useState(null);

  const [bearbeiteSpielerId, setBearbeiteSpielerId] = useState(null);
  const [bearbeiteSpielerForm, setBearbeiteSpielerForm] = useState(null);
  const [spielerBearbeitenFehler, setSpielerBearbeitenFehler] = useState(null);
  const [spielerBearbeitenLadend, setSpielerBearbeitenLadend] = useState(false);
  const [spielerLoeschenBestaetigung, setSpielerLoeschenBestaetigung] = useState(null);
  const [listenFehler, setListenFehler] = useState(null);
  const [spielerLoeschenLadend, setSpielerLoeschenLadend] = useState(false);

  const [zurueckgesetztFuerId, setZurueckgesetztFuerId] = useState(null);
  const [zurueckgesetztesPasswort, setZurueckgesetztesPasswort] = useState(null);
  const [resetLadendId, setResetLadendId] = useState(null);

  const [spielerFilter, setSpielerFilter] = useState("alle"); // "alle" | "unzugeordnet" | mannschaftId

  const sichtbareSpieler = profil.ist_admin ? spielerListe : spielerListe.filter((s) => s.mannschaft_id === profil.mannschaft_id);
  const gefilterteSpieler =
    spielerFilter === "alle" ? sichtbareSpieler
    : spielerFilter === "unzugeordnet" ? sichtbareSpieler.filter((s) => !s.mannschaft_id)
    : sichtbareSpieler.filter((s) => s.mannschaft_id === spielerFilter);
  const sichtbareMannschaften = profil.ist_admin ? mannschaften : mannschaften.filter((m) => m.id === profil.mannschaft_id);

  async function ladenAlles() {
    const [{ data: m }, { data: s }, { data: k }] = await Promise.all([
      supabase.from("mannschaften").select("*"),
      supabase.from("profiles").select("*").order("nachname"),
      supabase.from("spieler_kontakte").select("*").eq("aktiviert", false).order("nachname"),
    ]);
    if (m) setMannschaften(sortiereMannschaften(m));
    if (s) setSpielerListe(s);
    if (k) setKontakte(k);
  }

  useEffect(() => { ladenAlles(); }, []);

  function spielerBearbeitenStarten(s) {
    setSpielerBearbeitenFehler(null);
    setBearbeiteSpielerId(s.id);
    setBearbeiteSpielerForm({
      vorname: s.vorname,
      nachname: s.nachname,
      geburtstag: s.geburtstag ?? "",
      email: s.email,
      rang: s.rang,
      // Bereits vorhandene "keine Mannschaft" als bewusste Auswahl darstellen,
      // damit sie sich von "noch nichts gewählt" unterscheidet
      mannschaftId: s.mannschaft_id ?? (profil.ist_admin ? "ohne" : ""),
      istAdmin: s.ist_admin ?? false,
      darfNews: s.darf_news ?? false,
      darfNewsAlle: s.darf_news_alle ?? false,
      darfNewsAlleVorher: s.darf_news_alle ?? false, // um zu erkennen, ob sich etwas geändert hat
      passnummer: s.passnummer ?? "",
    });
  }

  async function spielerBearbeitenSpeichern() {
    setSpielerBearbeitenFehler(null);
    setSpielerBearbeitenLadend(true);
    const { data, error } = await supabase.functions.invoke("update-spieler", {
      body: {
        spielerId: bearbeiteSpielerId,
        ...bearbeiteSpielerForm,
        mannschaftId: bearbeiteSpielerForm.mannschaftId === "ohne" ? null : bearbeiteSpielerForm.mannschaftId,
        darfNews: bearbeiteSpielerForm.darfNews,
        passnummer: bearbeiteSpielerForm.passnummer,
      },
    });
    if (error || data?.error) {
      setSpielerBearbeitenLadend(false);
      setSpielerBearbeitenFehler(await echteFehlermeldung(error, data));
      return;
    }

    // Die Zusatzberechtigung "für alle Mannschaften" läuft über eine eigene Datenbank-Funktion,
    // die selbst prüft, dass nur Admins sie vergeben dürfen. Ohne "Darf Neuigkeiten schreiben" entfällt sie.
    if (profil.ist_admin) {
      const neuerWert = Boolean(bearbeiteSpielerForm.darfNews && bearbeiteSpielerForm.darfNewsAlle);
      if (neuerWert !== Boolean(bearbeiteSpielerForm.darfNewsAlleVorher)) {
        const { error: rechtFehler } = await supabase.rpc("setze_darf_news_alle", {
          p_spieler_id: bearbeiteSpielerId,
          p_wert: neuerWert,
        });
        if (rechtFehler) {
          setSpielerBearbeitenLadend(false);
          setSpielerBearbeitenFehler(`Die übrigen Änderungen sind gespeichert, aber „für alle Mannschaften“ nicht: ${rechtFehler.message}`);
          ladenAlles();
          return;
        }
      }
    }
    setSpielerBearbeitenLadend(false);
    setBearbeiteSpielerId(null);
    ladenAlles();
  }

  async function spielerLoeschen(spielerId) {
    if (spielerLoeschenBestaetigung !== spielerId) {
      setSpielerLoeschenBestaetigung(spielerId);
      return;
    }
    setSpielerLoeschenLadend(true);
    const { data, error } = await supabase.functions.invoke("delete-spieler", { body: { spielerId } });
    setSpielerLoeschenLadend(false);
    setSpielerLoeschenBestaetigung(null);
    if (error || data?.error) {
      const meldung = await echteFehlermeldung(error, data);
      setFehler(meldung);
      setListenFehler(meldung); // direkt an der Spielerliste anzeigen, nicht nur oben am Formular
      return;
    }
    setListenFehler(null);
    ladenAlles();
  }

  function generierePasswort() {
    const zeichen = "ABCDEFGHKLMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 10 }, () => zeichen[Math.floor(Math.random() * zeichen.length)]).join("");
  }

  async function passwortZuruecksetzen(spieler) {
    setResetLadendId(spieler.id);
    setZurueckgesetztFuerId(null);
    const neu = generierePasswort();
    const { data, error } = await supabase.functions.invoke("reset-spieler-passwort", {
      body: { spielerId: spieler.id, neuesPasswort: neu },
    });
    setResetLadendId(null);
    if (error || data?.error) {
      setFehler(await echteFehlermeldung(error, data));
      return;
    }
    setZurueckgesetztFuerId(spieler.id);
    setZurueckgesetztesPasswort(neu);
  }

  function kontaktUebernehmen(k) {
    setBearbeitenKontaktId(k.id);
    setForm({
      vorname: k.vorname,
      nachname: k.nachname,
      geburtstag: k.geburtstag ?? "",
      email: k.email ?? "",
      telefonHandy: k.telefon_handy ?? "",
      telefonFestnetz: k.telefon_festnetz ?? "",
      rang: "Spieler",
      mannschaftId: profil.ist_admin ? "" : (profil.mannschaft_id ?? ""),
    });
    setEinmalpasswort(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function spielerAnlegen() {
    setFehler(null);
    if (!form.vorname || !form.nachname || !form.email || !form.mannschaftId) {
      return setFehler("Bitte alle Pflichtfelder ausfüllen: Vorname, Nachname, E-Mail und Mannschaft. Auch 'Nicht zugewiesen' ist eine gültige Auswahl.");
    }
    setLadend(true);
    const einmalig = generierePasswort();

    const { data, error } = await supabase.functions.invoke("create-spieler", {
      body: {
        vorname: form.vorname,
        nachname: form.nachname,
        geburtstag: form.geburtstag,
        email: form.email,
        telefonHandy: form.telefonHandy,
        telefonFestnetz: form.telefonFestnetz,
        rang: form.rang,
        passnummer: form.passnummer,
        mannschaftId: form.mannschaftId === "ohne" ? null : form.mannschaftId,
        einmalpasswort: einmalig,
      },
    });

    setLadend(false);
    if (error || data?.error) {
      setFehler(await echteFehlermeldung(error, data));
      return;
    }
    setEinmalpasswort(einmalig);
    setErstellterSpieler({ vorname: form.vorname, email: form.email });

    if (bearbeitenKontaktId) {
      await supabase.from("spieler_kontakte").update({ aktiviert: true }).eq("id", bearbeitenKontaktId);
      setBearbeitenKontaktId(null);
    }

    setForm({ vorname: "", nachname: "", geburtstag: "", email: "", telefonHandy: "", telefonFestnetz: "", passnummer: "", rang: "Spieler", mannschaftId: form.mannschaftId });
    ladenAlles();
  }

  return (
    <div className="space-y-4 max-w-2xl">
      <KuendigungsAntraege profil={profil} onErledigt={ladenAlles} />

      {kontakte.length > 0 && (
        <div className="bg-white rounded-lg border p-5">
          <SectionLabel icon={Users}>Importierte Kontakte ({kontakte.length})</SectionLabel>
          <p className="text-xs text-gray-500 mb-3">Aus dem Telefonverzeichnis importiert, noch ohne App-Zugang. Klick auf „Übernehmen", um das Formular unten vorauszufüllen.</p>
          <div className="divide-y">
            {kontakte.map((k) => (
              <div key={k.id} className="flex items-center justify-between py-2 text-sm">
                <div>
                  <span>{k.vorname} {k.nachname}</span>
                  <span className="text-xs text-gray-400 ml-2">{k.telefon_handy || k.telefon_festnetz || "keine Nummer"}</span>
                </div>
                <button onClick={() => kontaktUebernehmen(k)} className="text-xs px-3 py-1.5 rounded-md text-white font-semibold" style={{ background: COLORS.petrol }}>
                  Übernehmen
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-lg border p-5">
        <SectionLabel icon={UserPlus}>Neuen Spieler anlegen</SectionLabel>
        {mannschaften.length === 0 && (
          <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>
            Noch keine Mannschaft vorhanden — bitte zuerst im Reiter „Mannschaften" eine anlegen.
          </p>
        )}
        <div className="grid sm:grid-cols-2 gap-3 mb-3">
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">Vorname *</label>
            <input placeholder="Vorname" value={form.vorname} onChange={(e) => setForm({ ...form, vorname: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">Nachname *</label>
            <input placeholder="Nachname" value={form.nachname} onChange={(e) => setForm({ ...form, nachname: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="min-w-0 overflow-hidden">
            <label className="block text-xs text-gray-400 mb-1">Geburtsdatum</label>
            <input type="date" style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }} value={form.geburtstag} onChange={(e) => setForm({ ...form, geburtstag: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">E-Mail *</label>
            <input placeholder="E-Mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">Passnummer</label>
            <input placeholder="optional" value={form.passnummer} onChange={(e) => setForm({ ...form, passnummer: e.target.value })} inputMode="numeric" className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">Handynummer</label>
            <input placeholder="optional" value={form.telefonHandy} onChange={(e) => setForm({ ...form, telefonHandy: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">Festnetznummer</label>
            <input placeholder="optional" value={form.telefonFestnetz} onChange={(e) => setForm({ ...form, telefonFestnetz: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">Rolle</label>
            <select value={form.rang} onChange={(e) => setForm({ ...form, rang: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm">
              <option>Mannschaftsführer</option>
              <option>stellv. Mannschaftsführer</option>
              <option>Spieler</option>
              <option>Ersatz</option>
            </select>
          </div>
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">Mannschaft *</label>
            <select value={form.mannschaftId} onChange={(e) => setForm({ ...form, mannschaftId: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm">
              <option value="">Mannschaft wählen…</option>
              {sichtbareMannschaften.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              {profil.ist_admin && <option value="ohne">Nicht zugewiesen</option>}
            </select>
          </div>
        </div>
        <p className="text-xs text-gray-400 mb-3">Hinweis: Ob Telefonnummer und E-Mail für andere Spieler sichtbar sind, entscheidet jeder Spieler selbst in seinen Einstellungen.</p>
        {fehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
        <button onClick={spielerAnlegen} disabled={ladend} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}>
          {ladend ? "Lege an…" : "Spieler anlegen"}
        </button>

        {einmalpasswort && erstellterSpieler && (
          <ZugangsNachricht
            vorname={erstellterSpieler.vorname}
            email={erstellterSpieler.email}
            passwort={einmalpasswort}
            onAbschliessen={() => { setEinmalpasswort(null); setErstellterSpieler(null); }}
          />
        )}
      </div>

      <div className="bg-white rounded-lg border p-5">
        <SectionLabel icon={Users}>{profil.ist_admin ? "Alle Spieler" : "Spieler meiner Mannschaft"}</SectionLabel>
        {profil.ist_admin && (
          <div className="flex flex-wrap gap-2 mb-4">
            <button
              onClick={() => setSpielerFilter("alle")}
              className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={spielerFilter === "alle" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}
            >
              Alle
            </button>
            {sichtbareMannschaften.map((m) => (
              <button
                key={m.id}
                onClick={() => setSpielerFilter(m.id)}
                className="px-3 py-1.5 rounded-full text-xs font-semibold"
                style={spielerFilter === m.id ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}
              >
                {m.name}
              </button>
            ))}
            <button
              onClick={() => setSpielerFilter("unzugeordnet")}
              className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={spielerFilter === "unzugeordnet" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}
            >
              Nicht zugewiesen
            </button>
          </div>
        )}
        {(() => {
          const offen = gefilterteSpieler.filter((s) => s.muss_passwort_aendern);
          if (offen.length === 0) return null;
          return (
            <p className="text-xs mb-3 p-2 rounded-md" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
              {offen.length === 1
                ? `${offen[0].vorname} ${offen[0].nachname} hat sich noch nie angemeldet und nutzt weiterhin das Einmalpasswort.`
                : `${offen.length} Spieler haben sich noch nie angemeldet: ${offen.map((s) => s.vorname).join(", ")}. Sie nutzen weiterhin ihr Einmalpasswort.`}
            </p>
          );
        })()}

        {listenFehler && (
          <p className="text-xs mb-3 p-2 rounded-md" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>{listenFehler}</p>
        )}
        <div className="divide-y">
          {gefilterteSpieler.map((s) => {
            if (bearbeiteSpielerId === s.id) {
              return (
                <div key={s.id} className="py-3 space-y-2">
                  <div className="grid sm:grid-cols-2 gap-2">
                    <div className="min-w-0">
                      <label className="block text-xs text-gray-400 mb-1">Vorname</label>
                      <input value={bearbeiteSpielerForm.vorname} onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, vorname: e.target.value })} placeholder="Vorname" className="w-full border rounded-md px-3 py-2 text-sm" />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs text-gray-400 mb-1">Nachname</label>
                      <input value={bearbeiteSpielerForm.nachname} onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, nachname: e.target.value })} placeholder="Nachname" className="w-full border rounded-md px-3 py-2 text-sm" />
                    </div>
                    <div className="min-w-0 overflow-hidden">
                      <label className="block text-xs text-gray-400 mb-1">Geburtsdatum</label>
                      <input type="date" style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }} value={bearbeiteSpielerForm.geburtstag} onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, geburtstag: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs text-gray-400 mb-1">E-Mail</label>
                      <input value={bearbeiteSpielerForm.email} onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, email: e.target.value })} placeholder="E-Mail" className="w-full border rounded-md px-3 py-2 text-sm" />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs text-gray-400 mb-1">Passnummer</label>
                      <input
                        value={bearbeiteSpielerForm.passnummer}
                        onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, passnummer: e.target.value })}
                        placeholder="z. B. 54712"
                        inputMode="numeric"
                        className="w-full border rounded-md px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs text-gray-400 mb-1">Rolle</label>
                      <select value={bearbeiteSpielerForm.rang} onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, rang: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm">
                        <option>Mannschaftsführer</option>
                        <option>stellv. Mannschaftsführer</option>
                        <option>Spieler</option>
                        <option>Ersatz</option>
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs text-gray-400 mb-1">Mannschaft</label>
                      <select value={bearbeiteSpielerForm.mannschaftId} onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, mannschaftId: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm">
                        <option value="">Mannschaft wählen…</option>
                        {sichtbareMannschaften.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        {profil.ist_admin && <option value="ohne">Nicht zugewiesen</option>}
                      </select>
                    </div>
                  </div>
                  {profil.ist_admin && (
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={bearbeiteSpielerForm.istAdmin}
                        onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, istAdmin: e.target.checked })}
                      />
                      Administrator-Rechte (voller Zugriff auf alle Mannschaften)
                    </label>
                  )}
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={bearbeiteSpielerForm.darfNews}
                      onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, darfNews: e.target.checked })}
                      className="mt-1"
                    />
                    <span>
                      Darf Neuigkeiten schreiben
                      <span className="block text-[11px] text-gray-400">
                        Auch ohne Mannschaftsführer-Rolle — etwa für jemanden, der die Vereinsnachrichten pflegt. Ohne die Zusatzoption schreibt er nur für die eigene Mannschaft.
                      </span>
                    </span>
                  </label>
                  {profil.ist_admin && bearbeiteSpielerForm.darfNews && (
                    <label className="flex items-start gap-2 text-sm ml-6">
                      <input
                        type="checkbox"
                        checked={Boolean(bearbeiteSpielerForm.darfNewsAlle)}
                        onChange={(e) => setBearbeiteSpielerForm({ ...bearbeiteSpielerForm, darfNewsAlle: e.target.checked })}
                        className="mt-1"
                      />
                      <span>
                        … auch für alle Mannschaften und den ganzen Verein
                        <span className="block text-[11px] text-gray-400">
                          Dann kann er bei jedem Beitrag wählen, wer ihn sieht.
                        </span>
                      </span>
                    </label>
                  )}
                  {spielerBearbeitenFehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{spielerBearbeitenFehler}</p>}
                  <div className="flex gap-2">
                    <button onClick={spielerBearbeitenSpeichern} disabled={spielerBearbeitenLadend} className="px-3 py-1.5 rounded-md text-white text-xs font-semibold" style={{ background: COLORS.orange, opacity: spielerBearbeitenLadend ? 0.6 : 1 }}>
                      {spielerBearbeitenLadend ? "Speichere…" : "Speichern"}
                    </button>
                    <button onClick={() => setBearbeiteSpielerId(null)} className="px-3 py-1.5 rounded-md text-xs border">Abbrechen</button>
                  </div>
                </div>
              );
            }

            return (
              <div key={s.id} className="py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar person={s} groesse={32} />
                    <div className="min-w-0">
                      <span className="text-sm">{s.vorname} {s.nachname}</span>
                      <span className="text-xs text-gray-400 ml-2">{s.rang}</span>
                      {!s.mannschaft_id && (
                        <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded-full ml-2" style={{ background: "#F1F1EF", color: "#999" }}>
                          Nicht zugewiesen
                        </span>
                      )}
                      {s.ist_admin && (
                        <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded-full text-white ml-2" style={{ background: COLORS.orange }}>
                          Admin
                        </span>
                      )}
                      {s.darf_news && !s.ist_admin && (
                        <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded-full ml-2" style={{ background: "#E4F2EE", color: COLORS.petrol }}>
                          {s.darf_news_alle ? "Neuigkeiten · alle Teams" : "Neuigkeiten"}
                        </span>
                      )}
                      {/* Zeigt, wer sich noch nie selbst angemeldet und ein eigenes Passwort vergeben hat */}
                      {s.muss_passwort_aendern ? (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-full ml-2 inline-flex items-center gap-1"
                          style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}
                          title="Nutzt noch das Einmalpasswort — hat sich also noch nicht selbst angemeldet"
                        >
                          <KeyRound size={9} /> noch nicht angemeldet
                        </span>
                      ) : (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-full ml-2 inline-flex items-center gap-1"
                          style={{ background: "#DDF0EA", color: COLORS.petrol }}
                          title="Hat sich angemeldet und ein eigenes Passwort vergeben"
                        >
                          <Check size={9} /> aktiv
                        </span>
                      )}
                    </div>
                  </div>
                  {spielerLoeschenBestaetigung === s.id ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs text-gray-500">Löschen?</span>
                      <button onClick={() => spielerLoeschen(s.id)} disabled={spielerLoeschenLadend} className="text-xs px-2 py-1 rounded-md text-white" style={{ background: COLORS.orangeDeep }}>
                        {spielerLoeschenLadend ? "…" : "Ja"}
                      </button>
                      <button onClick={() => setSpielerLoeschenBestaetigung(null)} className="text-xs px-2 py-1 rounded-md border">Nein</button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 shrink-0">
                      <button onClick={() => passwortZuruecksetzen(s)} disabled={resetLadendId === s.id} className="text-xs underline" style={{ color: COLORS.petrol }}>
                        {resetLadendId === s.id ? "…" : "Passwort zurücksetzen"}
                      </button>
                      <button onClick={() => spielerBearbeitenStarten(s)} className="text-gray-400 hover:text-gray-600"><Pencil size={15} /></button>
                      <button onClick={() => spielerLoeschen(s.id)} style={{ color: COLORS.orangeDeep }}><Trash2 size={15} /></button>
                    </div>
                  )}
                </div>
                {zurueckgesetztFuerId === s.id && (
                  <ZugangsNachricht
                    art="reset"
                    vorname={s.vorname}
                    email={s.email}
                    passwort={zurueckgesetztesPasswort}
                    onAbschliessen={() => { setZurueckgesetztFuerId(null); setZurueckgesetztesPasswort(null); }}
                  />
                )}
              </div>
            );
          })}
          {gefilterteSpieler.length === 0 && <p className="text-sm text-gray-400">Keine Spieler in dieser Auswahl.</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------- Umfragen ---------- */

function Umfragen({ profil, zielUmfrageId }) {
  // Admins und Mannschaftsführung (auch Stellvertreter) dürfen Umfragen an alle Spieler, an jede Mannschaft oder an
  // beliebige einzelne Spieler schicken
  const darfAlle = Boolean(profil.ist_admin || istTeamLeiter(profil));
  const [umfragen, setUmfragen] = useState([]);
  const [antwortenNachUmfrage, setAntwortenNachUmfrage] = useState({});
  const [aushilfen, setAushilfen] = useState([]);
  const [abschlussLaeuft, setAbschlussLaeuft] = useState(null);
  const [einplanenLaeuft, setEinplanenLaeuft] = useState(null); // "umfrageId:spielerId" solange ein Einplanen arbeitet
  const [zieleNachUmfrage, setZieleNachUmfrage] = useState({}); // { [umfrageId]: spielerId[] } – leer = "alle"
  const [spielerListe, setSpielerListe] = useState([]);
  const [mannschaften, setMannschaften] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [schreibschutzAus, setSchreibschutzAus] = useState(false);
  const schreibschutzTimer = useRef(null);
  const [antwortFehler, setAntwortFehler] = useState(null);

  const [form, setForm] = useState({
    titel: "", beschreibung: "", optionen: ["", ""], mehrfachauswahl: false, anonym: false,
    empfaenger: profil.ist_admin ? "alle" : "mannschaft",
    einzelneIds: [], mannschaftId: profil.ist_admin ? "" : (profil.mannschaft_id ?? ""), endetAm: "",
  });
  const [fehler, setFehler] = useState(null);
  const [speichernLadend, setSpeichernLadend] = useState(false);

  // still = true: im Hintergrund nachladen, ohne den Ladebildschirm. Sonst springt die
  // Seite beim Einplanen nach oben und man weiß nicht, ob etwas passiert ist.
  async function laden(still = false) {
    if (!still) setLadend(true);
    const [{ data: umfragenDaten }, { data: antwortenDaten }, { data: spielerDaten }, { data: zieleDaten }, { data: mannschaftenDaten }, { data: aushilfenDaten }] = await Promise.all([
      supabase.from("umfragen").select("*").eq("aktiv", true).order("erstellt_am", { ascending: false }),
      supabase.from("umfrage_antworten").select("umfrage_id, spieler_id, ausgewaehlte_optionen"),
      supabase.from("profiles").select("id, vorname, nachname, avatar_url"),
      supabase.from("umfrage_ziele").select("umfrage_id, spieler_id"),
      supabase.from("mannschaften").select("*"),
      supabase.from("spiel_aushilfen").select("spiel_id, spieler_id"),
    ]);
    setUmfragen(umfragenDaten ?? []);
    setAushilfen(aushilfenDaten ?? []);
    setSpielerListe(spielerDaten ?? []);
    setMannschaften(sortiereMannschaften(mannschaftenDaten));
    const antwortenGruppiert = {};
    (antwortenDaten ?? []).forEach((a) => {
      if (!antwortenGruppiert[a.umfrage_id]) antwortenGruppiert[a.umfrage_id] = [];
      antwortenGruppiert[a.umfrage_id].push(a);
    });
    setAntwortenNachUmfrage(antwortenGruppiert);
    const zieleGruppiert = {};
    (zieleDaten ?? []).forEach((z) => {
      if (!zieleGruppiert[z.umfrage_id]) zieleGruppiert[z.umfrage_id] = [];
      zieleGruppiert[z.umfrage_id].push(z.spieler_id);
    });
    setZieleNachUmfrage(zieleGruppiert);
    setLadend(false);
  }

  useEffect(() => { laden(); }, []);

  useEffect(() => {
    if (!zielUmfrageId || ladend) return;
    const element = document.getElementById(`umfrage-${zielUmfrageId}`);
    if (element) element.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [zielUmfrageId, ladend]);

  // Der Schreibschutz gilt für den Administrator: Antworten anderer lassen sich erst ändern, wenn er
  // ihn aufgehoben hat — wie in der Spielerplanung. Nach fünf Minuten greift er von selbst wieder.
  const SCHREIBSCHUTZ_DAUER_MS = 5 * 60 * 1000;
  function schreibschutzZeitVerlaengern() {
    if (schreibschutzTimer.current) clearTimeout(schreibschutzTimer.current);
    schreibschutzTimer.current = setTimeout(() => setSchreibschutzAus(false), SCHREIBSCHUTZ_DAUER_MS);
  }
  function schreibschutzUmschalten() {
    if (schreibschutzAus) {
      if (schreibschutzTimer.current) clearTimeout(schreibschutzTimer.current);
      setSchreibschutzAus(false);
      return;
    }
    setSchreibschutzAus(true);
    schreibschutzZeitVerlaengern();
  }
  useEffect(() => () => { if (schreibschutzTimer.current) clearTimeout(schreibschutzTimer.current); }, []);

  // Gibt zurück, ob gespeichert wurde. Ändern darf jeder seine eigene Antwort; für andere nur der
  // Administrator bei aufgehobenem Schreibschutz.
  async function antwortSetzen(umfrageId, spielerId, gewaehlt) {
    setAntwortFehler(null);
    const fremd = spielerId !== profil.id;
    if (fremd && !(profil.ist_admin && schreibschutzAus)) {
      setAntwortFehler("Antworten anderer lassen sich nur ändern, wenn der Schreibschutz aufgehoben ist.");
      return false;
    }
    if (!gewaehlt || gewaehlt.length === 0) return false;
    const umfrage = umfragen.find((u) => u.id === umfrageId);
    const bisher = (antwortenNachUmfrage[umfrageId] ?? []).find((a) => a.spieler_id === spielerId);
    // Sagt jemand bei einer Aushilfe-Anfrage zu, erfährt die Mannschaftsführung davon sofort — aber nur
    // beim ersten Mal. Wer seine Zusage später nur anders begründet oder bestätigt, löst keine zweite Mail aus.
    const warZusage = bisher ? istZusage(bisher, umfrage) : false;
    if (!fremd && umfrage?.art === "aushilfe" && !warZusage && istZusage({ ausgewaehlte_optionen: gewaehlt }, umfrage)) {
      supabase.functions.invoke("notify-aushilfe", {
        body: { art: "zusage", spielId: umfrage.bezug_spiel_id, spielerId: profil.id, umfrageId },
      }); // bewusst nicht awaited
    }
    const { error } = await supabase.from("umfrage_antworten").upsert(
      { umfrage_id: umfrageId, spieler_id: spielerId, ausgewaehlte_optionen: gewaehlt, beantwortet_am: new Date().toISOString() },
      { onConflict: "umfrage_id,spieler_id" }
    );
    if (error) {
      setAntwortFehler(
        fremd
          ? `Die Antwort konnte nicht geändert werden: ${error.message} (Falls das an den Rechten liegt: bitte das SQL „umfrage-antworten-aendern.sql“ ausführen.)`
          : `Die Antwort konnte nicht gespeichert werden: ${error.message}`
      );
      return false;
    }
    if (fremd) schreibschutzZeitVerlaengern();
    await laden(true);
    return true;
  }

  async function abstimmen(umfrageId, mehrfachauswahl, gewaehlt) {
    return antwortSetzen(umfrageId, profil.id, gewaehlt);
  }

  // Aus einer Verlegungs-Umfrage heraus einen Termin verbindlich ansetzen.
  // Das betroffene Spiel wird auf den neuen Termin gelegt und die Umfrage beendet.
  // Aushilfen für ein Spiel ein- oder wieder ausplanen
  // Hat der Spieler am selben Tag schon etwas anderes? Verbandsseitig ist die Zahl
  // der Aushilfe-Einsätze unbegrenzt, zwei Spiele gleichzeitig gehen aber trotzdem nicht.
  async function terminkonfliktText(spielerId, spielId) {
    // Die drei Grundabfragen laufen gleichzeitig statt nacheinander — auf dem Handy
    // war das die Hauptursache für die Wartezeit nach dem Tippen auf "einplanen".
    const [{ data: spiel }, { data: spielerDaten }, { data: andereEinsaetze }] = await Promise.all([
      supabase.from("verbands_spiele").select("datum, verlegt_auf").eq("id", spielId).maybeSingle(),
      supabase.from("profiles").select("mannschaft_id").eq("id", spielerId).maybeSingle(),
      supabase.from("spiel_aushilfen").select("spiel_id").eq("spieler_id", spielerId).neq("spiel_id", spielId),
    ]);
    const termin = spiel ? effektivesSpielDatum(spiel) : null;
    if (!termin) return null;
    const tag = tagesSchluessel(termin);
    const treffer = [];

    // 1. Spiele der eigenen Stammmannschaft am selben Tag
    const eigeneSpieleSuchen = async () => {
      if (!spielerDaten?.mannschaft_id) return [];
      const { data: saisons } = await supabase
        .from("saisons")
        .select("id")
        .eq("mannschaft_id", spielerDaten.mannschaft_id)
        .eq("aktiv", true);
      const saisonIds = (saisons ?? []).map((sa) => sa.id);
      if (saisonIds.length === 0) return [];
      const { data: eigeneSpiele } = await supabase
        .from("verbands_spiele")
        .select("id, datum, verlegt_auf, heimteam, gastteam, ist_heimspiel")
        .in("saison_id", saisonIds);
      return eigeneSpiele ?? [];
    };

    // 2. Bereits woanders als Aushilfe eingeplant
    const andereSpieleSuchen = async () => {
      const andereIds = [...new Set((andereEinsaetze ?? []).map((a) => a.spiel_id))];
      if (andereIds.length === 0) return [];
      const { data: andereSpiele } = await supabase
        .from("verbands_spiele")
        .select("id, datum, verlegt_auf, heimteam, gastteam, ist_heimspiel")
        .in("id", andereIds);
      return andereSpiele ?? [];
    };

    const [eigeneSpiele, andereSpiele] = await Promise.all([eigeneSpieleSuchen(), andereSpieleSuchen()]);

    eigeneSpiele.forEach((sp) => {
      const d = effektivesSpielDatum(sp);
      if (sp.id !== spielId && d && tagesSchluessel(d) === tag) {
        treffer.push(`eigenes Spiel gegen ${sp.ist_heimspiel ? sp.gastteam : sp.heimteam}`);
      }
    });
    andereSpiele.forEach((sp) => {
      const d = effektivesSpielDatum(sp);
      if (d && tagesSchluessel(d) === tag) {
        treffer.push(`schon als Aushilfe eingeplant gegen ${sp.ist_heimspiel ? sp.gastteam : sp.heimteam}`);
      }
    });

    if (treffer.length === 0) return null;
    return (
      `Achtung — am ${formatDatum(termin)} steht für diesen Spieler schon etwas an:\n\n` +
      treffer.map((t) => `• ${t}`).join("\n") +
      `\n\nTrotzdem einplanen?`
    );
  }

  // Trägt genau einen Spieler als Aushilfe ein (mit Terminprüfung und E-Mail).
  // Gibt true zurück, wenn der Spieler jetzt eingeplant ist.
  async function aushilfeEintragen(umfrage, spielerId) {
    const konflikt = await terminkonfliktText(spielerId, umfrage.bezug_spiel_id);
    if (konflikt && !window.confirm(konflikt)) return false;

    const { error } = await supabase.from("spiel_aushilfen").insert({
      spiel_id: umfrage.bezug_spiel_id,
      spieler_id: spielerId,
      umfrage_id: umfrage.id,
      zugeordnet_von: profil.id,
    });
    if (error) {
      setFehler(error.message);
      return false;
    }
    supabase.functions.invoke("notify-aushilfe", {
      body: { art: "eingeplant", spielId: umfrage.bezug_spiel_id, spielerId },
    }); // bewusst nicht awaited
    return true;
  }

  // Wie viele Spieler fehlen für das Spiel noch, und wer hat in dieser Umfrage
  // außerdem zugesagt, ist aber noch nicht eingeplant?
  async function bedarfPruefen(umfrage) {
    const spielId = umfrage.bezug_spiel_id;
    const [{ data: team }, { data: zusagenEigene }, { data: helferNun }, { data: antwortenNun }] = await Promise.all([
      umfrage.ziel_mannschaft_id
        ? supabase.from("mannschaften").select("benoetigte_spieler").eq("id", umfrage.ziel_mannschaft_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase.from("spielerplanung_meldungen").select("spieler_id").eq("spiel_id", spielId).eq("status", "ja"),
      supabase.from("spiel_aushilfen").select("spieler_id").eq("spiel_id", spielId),
      supabase.from("umfrage_antworten").select("spieler_id, ausgewaehlte_optionen").eq("umfrage_id", umfrage.id),
    ]);
    const benoetigt = team?.benoetigte_spieler ?? 4;
    const eingeplant = new Set((helferNun ?? []).map((h) => h.spieler_id));
    // Zusagen der eigenen Spieler und eingeplante Aushilfen — jeder höchstens einmal
    const verfuegbar = new Set([...(zusagenEigene ?? []).map((m) => m.spieler_id), ...eingeplant]).size;
    const offeneZusagen = (antwortenNun ?? [])
      .filter((a) => istZusage(a, umfrage) && !eingeplant.has(a.spieler_id))
      .map((a) => a.spieler_id);
    return { fehlend: benoetigt - verfuegbar, offeneZusagen };
  }

  async function aushilfeUmschalten(umfrage, spielerId, einplanen) {
    if (einplanenLaeuft) return; // Doppeltes Tippen würde sonst zweimal einplanen
    setFehler(null);
    if (!umfrage.bezug_spiel_id) return setFehler("Zu dieser Umfrage ist kein Spiel hinterlegt.");

    setEinplanenLaeuft(`${umfrage.id}:${spielerId}`);
    try {
      if (einplanen) {
        if (!(await aushilfeEintragen(umfrage, spielerId))) return;

        // Nach jedem Einplanen neu rechnen: Fehlt noch jemand, und gibt es weitere
        // Zusagen aus dieser Umfrage? Dann gleich anbieten, statt die Anfrage
        // zu schließen, obwohl noch ein Platz frei ist.
        let { fehlend, offeneZusagen } = await bedarfPruefen(umfrage);
        let zuletzt = spielerListe.find((p) => p.id === spielerId);
        let abgebrochen = false;

        while (fehlend > 0 && offeneZusagen.length > 0) {
          const naechsterId = offeneZusagen.shift();
          const naechster = spielerListe.find((p) => p.id === naechsterId);
          const wer = (p) => (p ? `${p.vorname} ${p.nachname}` : "Ein Spieler");
          const bedarfText = fehlend === 1 ? "fehlt noch 1 Spieler" : `fehlen noch ${fehlend} Spieler`;
          const weiter = window.confirm(
            `${wer(zuletzt)} ist eingeplant. Für das Spiel ${bedarfText}.\n\n` +
            `${wer(naechster)} hat ebenfalls zugesagt — auch einplanen?`
          );
          if (!weiter) { abgebrochen = true; break; }
          if (await aushilfeEintragen(umfrage, naechsterId)) {
            zuletzt = naechster;
            fehlend -= 1;
          }
        }

        if (fehlend > 0 && !abgebrochen) {
          window.alert(
            `Eingeplant. Für das Spiel ${fehlend === 1 ? "fehlt noch 1 Spieler" : `fehlen noch ${fehlend} Spieler`} — ` +
            `bisher hat sich niemand weiteres gemeldet. Die Anfrage bleibt offen.`
          );
        } else if (fehlend <= 0 && umfrage.aktiv !== false && window.confirm(
          "Alle Plätze sind besetzt. Soll die Anfrage jetzt abgeschlossen werden?\n\n" +
          "Die Umfrage wird beendet und alle Gefragten erfahren per E-Mail, wer aushilft."
        )) {
          await anfrageAbschliessen(umfrage);
        }
      } else {
        const { error } = await supabase
          .from("spiel_aushilfen")
          .delete()
          .eq("spiel_id", umfrage.bezug_spiel_id)
          .eq("spieler_id", spielerId);
        if (error) return setFehler(error.message);
      }
    } finally {
      await laden(true);
      setEinplanenLaeuft(null);
    }
  }

  // Aushilfe-Anfrage beenden und alle Gefragten über das Ergebnis informieren
  async function anfrageAbschliessen(umfrage) {
    if (abschlussLaeuft) return; // verhindert doppelten Versand bei mehrfachem Tippen
    setFehler(null);
    setAbschlussLaeuft(umfrage.id);
    try {
      const { error } = await supabase.from("umfragen").update({ aktiv: false }).eq("id", umfrage.id);
      if (error) return setFehler(error.message);
      const { data, error: mailFehler } = await supabase.functions.invoke("notify-aushilfe-abschluss", {
        body: { umfrageId: umfrage.id },
      });
      if (mailFehler || data?.error) {
        setFehler(`Die Umfrage wurde beendet, die Info-Mail schlug aber fehl: ${await echteFehlermeldung(mailFehler, data)}`);
      }
      await laden(true);
    } finally {
      setAbschlussLaeuft(null);
    }
  }

  async function terminAnsetzen(umfrage, datumTag, optionText) {
    if (!umfrage.bezug_spiel_id) return setFehler("Zu dieser Umfrage ist kein Spiel hinterlegt.");
    setFehler(null);

    const { data: spiel } = await supabase
      .from("verbands_spiele")
      .select("*")
      .eq("id", umfrage.bezug_spiel_id)
      .maybeSingle();
    if (!spiel) return setFehler("Das zugehörige Spiel wurde nicht gefunden.");

    // Uhrzeit: Neue Terminumfragen nennen sie in der Option, ältere nicht — dann gilt die vom ursprünglichen Termin
    const ursprung = new Date(spiel.datum);
    const zeit = String(optionText ?? "").match(/(\d{1,2}):(\d{2})/);
    const std = zeit ? Number(zeit[1]) : ursprung.getHours();
    const min = zeit ? Number(zeit[2]) : ursprung.getMinutes();
    const [jahr, monat, tag] = datumTag.split("-").map(Number);
    const neuerTermin = new Date(jahr, monat - 1, tag, std, min, 0, 0);

    // Heim oder Auswärts: Steht in der Beschreibung der Umfrage ("… findet dann als Heimspiel statt")
    const ort = String(umfrage.beschreibung ?? "").match(/als (Heimspiel|Auswärtsspiel) statt/);
    const sollHeim = ort ? ort[1] === "Heimspiel" : Boolean(spiel.ist_heimspiel);
    const tauschen = sollHeim !== Boolean(spiel.ist_heimspiel) && !spiel.ergebnis;

    const bestaetigt = window.confirm(
      `Spiel gegen ${spiel.ist_heimspiel ? spiel.gastteam : spiel.heimteam} verbindlich auf ` +
      `${neuerTermin.toLocaleString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} Uhr legen?\n\n` +
      (tauschen ? `Das Spiel wird dabei zum ${sollHeim ? "Heimspiel" : "Auswärtsspiel"}.\n\n` : "") +
      `Bitte nur bestätigen, wenn der Termin mit dem Gegner abgesprochen ist. ` +
      `Die bisherigen Rückmeldungen zu diesem Spiel werden zurückgesetzt — bei einer Rücknahme der Verlegung kommen sie wieder.`
    );
    if (!bestaetigt) return;

    const ergebnis = await spielVerlegenAusfuehren({
      spiel,
      neuerTermin,
      grund: "Neuer Termin aus der Umfrage",
      tauschen,
      mannschaftId: umfrage.ziel_mannschaft_id ?? umfrage.mannschaft_id ?? null,
      profil,
    });
    if (ergebnis.fehler) return setFehler(ergebnis.fehler);

    await supabase.from("umfragen").update({ endet_am: new Date().toISOString() }).eq("id", umfrage.id);
    if (ergebnis.hinweise.length > 0) window.alert(`Hinweis: ${ergebnis.hinweise.join(" · ")}`);

    laden();
  }

  async function umfrageSpeichern(umfrageId, werte) {
    setFehler(null);
    const { error } = await supabase.from("umfragen").update(werte).eq("id", umfrageId);
    if (error) return setFehler(error.message);
    laden();
  }

  async function beenden(umfrageId) {
    await supabase.from("umfragen").update({ endet_am: new Date().toISOString() }).eq("id", umfrageId);
    laden();
  }

  async function loeschen(umfrageId) {
    await supabase.from("umfragen").delete().eq("id", umfrageId);
    laden();
  }

  function optionHinzufuegen() {
    setForm((f) => ({ ...f, optionen: [...f.optionen, ""] }));
  }
  function optionAendern(i, wert) {
    setForm((f) => ({ ...f, optionen: f.optionen.map((o, idx) => (idx === i ? wert : o)) }));
  }
  function optionEntfernen(i) {
    setForm((f) => ({ ...f, optionen: f.optionen.filter((_, idx) => idx !== i) }));
  }

  async function umfrageErstellen() {
    setFehler(null);
    const optionenBereinigt = form.optionen.map((o) => o.trim()).filter(Boolean);
    if (!form.titel.trim()) return setFehler("Bitte einen Titel eingeben.");
    if (optionenBereinigt.length < 2) return setFehler("Bitte mindestens 2 Antwortoptionen angeben.");
    if (form.empfaenger === "einzeln" && form.einzelneIds.length === 0) return setFehler("Bitte mindestens einen Spieler auswählen.");
    if (form.empfaenger === "mannschaft" && !form.mannschaftId) return setFehler("Bitte eine Mannschaft auswählen.");

    // Team-Leiter müssen (wegen der Datenbank-Berechtigung) immer ihre eigene Mannschaft als
    // Bezug hinterlegen, auch wenn sie einzelne Spieler auswählen. Die eigentliche Sichtbarkeit
    // steuern trotzdem weiterhin die einzelnen Ziel-Einträge unten.
    const mannschaftIdFuerInsert = form.empfaenger === "mannschaft"
      ? form.mannschaftId
      : (!darfAlle ? profil.mannschaft_id : null);

    setSpeichernLadend(true);
    const { data: neueUmfrage, error } = await supabase
      .from("umfragen")
      .insert({
        titel: form.titel.trim(),
        beschreibung: form.beschreibung.trim() || null,
        optionen: optionenBereinigt,
        mehrfachauswahl: form.mehrfachauswahl,
        anonym: form.anonym,
        erstellt_von: profil.id,
        mannschaft_id: mannschaftIdFuerInsert,
        endet_am: form.endetAm ? new Date(form.endetAm).toISOString() : null,
      })
      .select()
      .single();

    if (error) {
      setSpeichernLadend(false);
      return setFehler(error.message);
    }

    let empfaengerIds = null;
    if (form.empfaenger === "einzeln") {
      empfaengerIds = form.einzelneIds;
    } else if (form.empfaenger === "mannschaft") {
      const { data: teamSpieler } = await supabase.from("profiles").select("id").eq("mannschaft_id", form.mannschaftId);
      empfaengerIds = (teamSpieler ?? []).map((s) => s.id);
    }

    if (empfaengerIds) {
      await supabase.from("umfrage_ziele").insert(empfaengerIds.map((spieler_id) => ({ umfrage_id: neueUmfrage.id, spieler_id })));
    }

    supabase.functions.invoke("notify-neue-umfrage", {
      body: { umfrageId: neueUmfrage.id, titel: form.titel.trim(), beschreibung: form.beschreibung.trim() || null, empfaengerIds },
    }); // bewusst nicht awaited

    setSpeichernLadend(false);
    setForm({
      titel: "", beschreibung: "", optionen: ["", ""], mehrfachauswahl: false, anonym: false,
      empfaenger: profil.ist_admin ? "alle" : "mannschaft",
      einzelneIds: [], mannschaftId: profil.ist_admin ? "" : (profil.mannschaft_id ?? ""), endetAm: "",
    });
    laden();
  }

  if (ladend) return <Leerzustand text="Lade Umfragen…" />;

  return (
    <div className="space-y-4 max-w-2xl">
      {profil.ist_admin && umfragen.length > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border"
          style={{ background: schreibschutzAus ? "#FBE2DA" : COLORS.paper }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {schreibschutzAus ? <Unlock size={15} style={{ color: COLORS.orangeDeep }} /> : <Lock size={15} className="text-gray-400" />}
            <p className="text-xs" style={{ color: schreibschutzAus ? COLORS.orangeDeep : "#6b7280" }}>
              {schreibschutzAus
                ? "Schreibschutz aufgehoben — du kannst jetzt die Antworten der Spieler ändern (nicht bei anonymen Umfragen)."
                : "Schreibschutz aktiv — du kannst nur deine eigene Antwort ändern."}
            </p>
          </div>
          <button
            onClick={schreibschutzUmschalten}
            className="text-xs px-3 py-1.5 rounded-md font-semibold shrink-0"
            style={schreibschutzAus
              ? { background: COLORS.orangeDeep, color: "white" }
              : { border: `1px solid ${COLORS.petrol}`, color: COLORS.petrol }}
          >
            {schreibschutzAus ? "Wieder sperren" : "Schreibschutz aufheben"}
          </button>
        </div>
      )}
      {antwortFehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{antwortFehler}</p>}
      {(profil.ist_admin || istTeamLeiter(profil)) && (
        <div className="bg-white rounded-lg border p-5">
          <SectionLabel icon={Vote}>Neue Umfrage erstellen</SectionLabel>
          <input
            placeholder="Titel"
            value={form.titel}
            onChange={(e) => setForm({ ...form, titel: e.target.value })}
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
          />
          <textarea
            placeholder="Beschreibung (optional)"
            value={form.beschreibung}
            onChange={(e) => setForm({ ...form, beschreibung: e.target.value })}
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
            rows={2}
          />
          <label className="block text-xs text-gray-500 mb-1">Antwortoptionen</label>
          <div className="space-y-2 mb-2">
            {form.optionen.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input
                  value={o}
                  onChange={(e) => optionAendern(i, e.target.value)}
                  placeholder={`Option ${i + 1}`}
                  className="flex-1 border rounded-md px-3 py-2 text-sm"
                />
                {form.optionen.length > 2 && (
                  <button onClick={() => optionEntfernen(i)} className="px-2 text-gray-400">
                    <X size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <button onClick={optionHinzufuegen} className="text-xs mb-4" style={{ color: COLORS.petrol }}>
            + weitere Option
          </button>

          <label className="flex items-center gap-2 text-sm mb-4">
            <input type="checkbox" checked={form.mehrfachauswahl} onChange={(e) => setForm({ ...form, mehrfachauswahl: e.target.checked })} />
            Mehrfachauswahl erlauben
          </label>

          <label className="flex items-center gap-2 text-sm mb-4">
            <input type="checkbox" checked={form.anonym} onChange={(e) => setForm({ ...form, anonym: e.target.checked })} />
            Anonym (niemand sieht, wer wie abgestimmt hat — nur das Gesamtergebnis)
          </label>

          <label className="block text-xs text-gray-500 mb-1">Empfänger</label>
          <div className="flex gap-2 mb-3">
            {darfAlle && (
              <button
                onClick={() => setForm({ ...form, empfaenger: "alle" })}
                className="px-3 py-1.5 rounded-full text-sm font-semibold"
                style={form.empfaenger === "alle" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}
              >
                Alle Spieler
              </button>
            )}
            <button
              onClick={() => setForm({ ...form, empfaenger: "einzeln" })}
              className="px-3 py-1.5 rounded-full text-sm font-semibold"
              style={form.empfaenger === "einzeln" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}
            >
              Einzelne Spieler
            </button>
            <button
              onClick={() => setForm({ ...form, empfaenger: "mannschaft", mannschaftId: darfAlle ? (form.mannschaftId || profil.mannschaft_id || "") : profil.mannschaft_id })}
              className="px-3 py-1.5 rounded-full text-sm font-semibold"
              style={form.empfaenger === "mannschaft" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}
            >
              {darfAlle ? "Eine Mannschaft" : "Meine Mannschaft"}
            </button>
          </div>

          {form.empfaenger === "mannschaft" && darfAlle && (
            <select
              value={form.mannschaftId}
              onChange={(e) => setForm({ ...form, mannschaftId: e.target.value })}
              className="w-full border rounded-md px-3 py-2 text-sm mb-3"
            >
              <option value="">Mannschaft wählen…</option>
              {mannschaften.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          )}

          {form.empfaenger === "einzeln" && (
            <div className="grid sm:grid-cols-2 gap-1 mb-3 max-h-40 overflow-y-auto border rounded-md p-2">
              {spielerListe.filter((s) => darfAlle || s.mannschaft_id === profil.mannschaft_id).map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm py-1">
                  <input
                    type="checkbox"
                    checked={form.einzelneIds.includes(s.id)}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        einzelneIds: e.target.checked ? [...f.einzelneIds, s.id] : f.einzelneIds.filter((id) => id !== s.id),
                      }))
                    }
                  />
                  {s.vorname} {s.nachname}
                </label>
              ))}
            </div>
          )}

          <label className="block text-xs text-gray-500 mb-1">
            Endet am (optional — sonst läuft die Umfrage, bis alle abgestimmt haben oder du sie manuell beendest)
          </label>
          <div className="flex gap-2 mb-4">
            <input
              type="datetime-local"
              value={form.endetAm}
              onChange={(e) => setForm({ ...form, endetAm: e.target.value })}
              className="flex-1 border rounded-md px-3 py-2 text-sm"
            />
            {form.endetAm && (
              <button
                type="button"
                onClick={() => setForm({ ...form, endetAm: "" })}
                className="px-3 py-2 rounded-md text-sm border text-gray-500"
              >
                Leeren
              </button>
            )}
          </div>

          <p className="text-xs text-gray-500 mb-3 flex items-start gap-1.5">
            <Mail size={13} className="mt-0.5 shrink-0" />
            <span>
              Alle ausgewählten Spieler bekommen die Umfrage automatisch per E-Mail zugeschickt — außer sie
              haben E-Mails zu Umfragen in ihren Einstellungen abgeschaltet.
            </span>
          </p>

          {fehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
          <button
            onClick={umfrageErstellen}
            disabled={speichernLadend}
            className="px-4 py-2 rounded-md text-white text-sm font-semibold"
            style={{ background: COLORS.orange, opacity: speichernLadend ? 0.6 : 1 }}
          >
            {speichernLadend ? "Erstelle…" : "Umfrage erstellen"}
          </button>
        </div>
      )}

      {umfragen.length === 0 ? (
        <Leerzustand text="Keine aktiven Umfragen." />
      ) : (
        umfragen.map((u) => {
          const ziele = zieleNachUmfrage[u.id] ?? [];
          const zielAnzahl = ziele.length > 0 ? ziele.length : spielerListe.length;
          return (
            <UmfrageKarte
              key={u.id}
              umfrage={u}
              antworten={antwortenNachUmfrage[u.id] ?? []}
              zielAnzahl={zielAnzahl}
              zielIds={ziele}
              profil={profil}
              spielerListe={spielerListe}
              hervorgehoben={u.id === zielUmfrageId}
              onAbstimmen={(gewaehlt) => abstimmen(u.id, u.mehrfachauswahl, gewaehlt)}
              schreibschutzAus={schreibschutzAus}
              onAntwortAendern={(spielerId, gewaehlt) => antwortSetzen(u.id, spielerId, gewaehlt)}
              onBeenden={() => beenden(u.id)}
              onSpeichern={(werte) => umfrageSpeichern(u.id, werte)}
              onLoeschen={() => loeschen(u.id)}
              onTerminAnsetzen={terminAnsetzen}
              aushilfen={aushilfen.filter((a) => a.spiel_id === u.bezug_spiel_id)}
              onAushilfeUmschalten={aushilfeUmschalten}
              einplanenLaeuft={einplanenLaeuft}
              onAnfrageAbschliessen={() => anfrageAbschliessen(u)}
              abschlussLaeuft={abschlussLaeuft === u.id}
            />
          );
        })
      )}
    </div>
  );
}

// Aus einer Antwortoption wie "Fr, 09.10.2026" das Datum herauslesen
function terminAusOption(option) {
  const treffer = String(option ?? "").match(/(\d{2})\.(\d{2})\.(\d{4})/);
  if (!treffer) return null;
  const [, tag, monat, jahr] = treffer;
  return `${jahr}-${monat}-${tag}`;
}

function UmfrageKarte({ umfrage, antworten, zielAnzahl, zielIds = [], profil, spielerListe, hervorgehoben, onAbstimmen, schreibschutzAus = false, onAntwortAendern, onBeenden, onLoeschen, onTerminAnsetzen, onSpeichern, aushilfen = [], onAushilfeUmschalten, einplanenLaeuft = null, onAnfrageAbschliessen, abschlussLaeuft = false }) {
  const eigeneAntwort = antworten.find((a) => a.spieler_id === profil.id);
  const [auswahl, setAuswahl] = useState(eigeneAntwort?.ausgewaehlte_optionen ?? []);
  const [loeschenBestaetigen, setLoeschenBestaetigen] = useState(false);
  const [bearbeiten, setBearbeiten] = useState(false);
  const [entwurf, setEntwurf] = useState({ titel: "", beschreibung: "", endetAm: "" });
  const [speichertGerade, setSpeichertGerade] = useState(false);
  const [aendern, setAendern] = useState(false); // eigene Antwort wird gerade geändert
  const [abstimmenLaeuft, setAbstimmenLaeuft] = useState(false);
  const [fremdLaeuft, setFremdLaeuft] = useState(null); // spielerId, dessen Antwort gerade gespeichert wird

  const zeitAbgelaufen = Boolean(umfrage.endet_am) && new Date(umfrage.endet_am) <= new Date();
  // Beendet erst, wenn wirklich JEDER Angefragte geantwortet hat — geprüft Person für
  // Person, nicht nur über die Anzahl. Sonst reicht eine einzige fremde Antwort, wenn
  // ein Spieler aus Datenschutzgründen nur seinen eigenen Ziel-Eintrag sehen darf.
  const beantwortetVon = new Set(antworten.map((a) => a.spieler_id));
  const alleAbgestimmt = zielIds.length > 0
    ? zielIds.length >= zielAnzahl && zielIds.every((id) => beantwortetVon.has(id))
    : zielAnzahl > 0 && antworten.length >= zielAnzahl;
  const istBeendet = zeitAbgelaufen || alleAbgestimmt;

  const zeigeErgebnis = (istBeendet || Boolean(eigeneAntwort)) && !aendern;
  // Die eigene Antwort lässt sich ändern, solange die Frist nicht abgelaufen ist
  const kannAendern = Boolean(eigeneAntwort) && !zeitAbgelaufen;
  // Der Administrator darf bei aufgehobenem Schreibschutz die Antworten der anderen ändern — bei anonymen
  // Umfragen nicht, denn dort ist nicht sichtbar, wer wie geantwortet hat
  const adminBearbeitet = Boolean(profil.ist_admin) && schreibschutzAus && !umfrage.anonym && !zeitAbgelaufen;

  async function abschicken() {
    setAbstimmenLaeuft(true);
    const ok = await onAbstimmen(auswahl);
    setAbstimmenLaeuft(false);
    if (ok !== false) setAendern(false);
  }

  async function fremdeAntwortSetzen(spielerId, index, aktuelle) {
    const ausgewaehlt = aktuelle ?? [];
    let neu;
    if (umfrage.mehrfachauswahl) {
      neu = ausgewaehlt.includes(index) ? ausgewaehlt.filter((i) => i !== index) : [...ausgewaehlt, index];
      if (neu.length === 0) return; // eine Antwort ohne Auswahl gibt es nicht
    } else {
      neu = [index];
    }
    setFremdLaeuft(spielerId);
    await onAntwortAendern?.(spielerId, neu);
    setFremdLaeuft(null);
  }

  function toggle(index) {
    if (umfrage.mehrfachauswahl) {
      setAuswahl((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
    } else {
      setAuswahl([index]);
    }
  }

  const gesamtStimmen = antworten.length;

  return (
    <div id={`umfrage-${umfrage.id}`} className="bg-white rounded-lg border p-5" style={hervorgehoben ? { boxShadow: `0 0 0 2px ${COLORS.orange}` } : {}}>
      <div className="mb-1">
        {/* Titel über die volle Breite, damit er nicht Wort für Wort umbricht */}
        <div className="flex items-start gap-2 min-w-0">
          <Vote size={16} className="mt-0.5 shrink-0" style={{ color: COLORS.orange }} />
          <h3 className="font-semibold text-sm min-w-0 flex-1" style={{ color: COLORS.anthracite }}>{umfrage.titel}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-1.5 pl-6">
          {umfrage.art === "verlegung" && (
            <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full text-white flex items-center gap-1 shrink-0" style={{ background: COLORS.konflikt }}>
              <CalendarClock size={10} /> Verlegung
            </span>
          )}
          {umfrage.art === "aushilfe" && (
            <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full shrink-0" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
              Aushilfe
            </span>
          )}
          {istBeendet && (
            <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full text-white shrink-0" style={{ background: COLORS.anthracite }}>
              Beendet
            </span>
          )}
        {(profil.ist_admin || umfrage.erstellt_von === profil.id) && (
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {loeschenBestaetigen ? (
              <>
                <span className="text-xs text-gray-500 w-full sm:w-auto">Wirklich löschen?</span>
                <button onClick={onLoeschen} className="text-xs px-2 py-1 rounded-md text-white" style={{ background: COLORS.orangeDeep }}>
                  Ja
                </button>
                <button onClick={() => setLoeschenBestaetigen(false)} className="text-xs px-2 py-1 rounded-md border">
                  Nein
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => {
                    setEntwurf({
                      titel: umfrage.titel ?? "",
                      beschreibung: umfrage.beschreibung ?? "",
                      endetAm: umfrage.endet_am ? umfrage.endet_am.slice(0, 10) : "",
                    });
                    setBearbeiten(true);
                  }}
                  className="text-xs underline"
                  style={{ color: COLORS.petrol }}
                >
                  Bearbeiten
                </button>
                {!istBeendet && (
                  <button onClick={onBeenden} className="text-xs underline" style={{ color: COLORS.petrol }}>
                    Jetzt beenden
                  </button>
                )}
                <button onClick={() => setLoeschenBestaetigen(true)} className="text-xs underline" style={{ color: COLORS.orangeDeep }}>
                  Löschen
                </button>
              </>
            )}
          </div>
        )}
        </div>
      </div>
      {bearbeiten ? (
        <div className="space-y-2 mb-3 p-3 rounded-md" style={{ background: COLORS.paper }}>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Titel</label>
            <input
              value={entwurf.titel}
              onChange={(e) => setEntwurf({ ...entwurf, titel: e.target.value })}
              className="w-full border rounded-md px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Beschreibung</label>
            <textarea
              value={entwurf.beschreibung}
              onChange={(e) => setEntwurf({ ...entwurf, beschreibung: e.target.value })}
              rows={3}
              className="w-full border rounded-md px-3 py-2 text-sm resize-y"
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs text-gray-400 mb-1">Läuft bis</label>
            <input
              type="date"
              value={entwurf.endetAm}
              onChange={(e) => setEntwurf({ ...entwurf, endetAm: e.target.value })}
              style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }}
              className="w-full border rounded-md px-3 py-2 text-sm"
            />
          </div>
          <p className="text-[11px] text-gray-400">
            Die Antwortmöglichkeiten bleiben unverändert — sonst würden bereits abgegebene Stimmen
            nicht mehr zur Frage passen. Es geht auch keine neue E-Mail raus.
          </p>
          <div className="flex gap-2">
            <button
              onClick={async () => {
                if (!entwurf.titel.trim()) return;
                setSpeichertGerade(true);
                await onSpeichern?.({
                  titel: entwurf.titel.trim(),
                  beschreibung: entwurf.beschreibung.trim() || null,
                  endet_am: entwurf.endetAm ? new Date(`${entwurf.endetAm}T23:59:59`).toISOString() : null,
                });
                setSpeichertGerade(false);
                setBearbeiten(false);
              }}
              disabled={speichertGerade}
              className="px-3 py-1.5 rounded-md text-white text-xs font-semibold"
              style={{ background: COLORS.orange, opacity: speichertGerade ? 0.6 : 1 }}
            >
              {speichertGerade ? "Speichere…" : "Speichern"}
            </button>
            <button onClick={() => setBearbeiten(false)} className="px-3 py-1.5 rounded-md text-xs border">
              Abbrechen
            </button>
          </div>
        </div>
      ) : (
        umfrage.beschreibung && <p className="text-sm text-gray-500 mb-3">{umfrage.beschreibung}</p>
      )}
      {!istBeendet && umfrage.endet_am && (
        <p className="text-xs text-gray-400 mb-2">Endet am {formatDatum(umfrage.endet_am)}</p>
      )}
      {!istBeendet && zielAnzahl > 0 && (
        <p className="text-xs mb-2" style={{ color: COLORS.orange }}>
          {antworten.length} von {zielAnzahl} haben abgestimmt — noch {zielAnzahl - antworten.length} ausstehend
        </p>
      )}

      {umfrage.anonym ? (
        <p className="text-xs mb-2 flex items-center gap-1" style={{ color: "#999" }}>
          <HelpCircle size={12} /> Anonyme Umfrage — niemand sieht, wer wie abgestimmt hat.
        </p>
      ) : (
        <p className="text-xs mb-2 flex items-center gap-1" style={{ color: "#999" }}>
          <HelpCircle size={12} /> Nicht anonym — dein Name wird bei deiner Antwort angezeigt.
        </p>
      )}

      {zeigeErgebnis ? (
        <div className="space-y-2">
          {umfrage.optionen.map((option, i) => {
            const stimmenderIds = antworten.filter((a) => a.ausgewaehlte_optionen.includes(i)).map((a) => a.spieler_id);
            const stimmenFuerOption = stimmenderIds.length;
            const prozent = gesamtStimmen === 0 ? 0 : Math.round((stimmenFuerOption / gesamtStimmen) * 100);
            const istEigene = eigeneAntwort?.ausgewaehlte_optionen.includes(i);
            const namen = !umfrage.anonym
              ? stimmenderIds
                  .map((id) => spielerListe.find((s) => s.id === id))
                  .filter(Boolean)
                  .map((s) => `${s.vorname} ${s.nachname}`)
              : [];
            return (
              <div key={i}>
                <div className="flex justify-between text-xs mb-1">
                  <span style={istEigene ? { color: COLORS.orangeDeep, fontWeight: 600 } : { color: COLORS.anthracite }}>
                    {option} {istEigene && "✓"}
                  </span>
                  <span className="text-gray-400">{stimmenFuerOption} · {prozent}%</span>
                </div>
                <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${prozent}%`, background: COLORS.petrol }} />
                </div>
                {namen.length > 0 && <p className="text-[11px] text-gray-400 mt-1">{namen.join(", ")}</p>}
                {umfrage.art === "aushilfe" && darfMannschaftVerwalten(profil, umfrage.ziel_mannschaft_id) &&
                  String(option).toLowerCase().startsWith("ja") && stimmenderIds.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {stimmenderIds.map((id) => {
                        const person = spielerListe.find((s) => s.id === id);
                        const eingeplant = aushilfen.some((a) => a.spieler_id === id);
                        return (
                          <div key={id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <Avatar person={person} groesse={20} />
                              <span className="truncate">{person ? `${person.vorname} ${person.nachname}` : "Unbekannt"}</span>
                            </span>
                            <button
                              onClick={() => onAushilfeUmschalten?.(umfrage, id, !eingeplant)}
                              disabled={Boolean(einplanenLaeuft)}
                              className="px-2 py-1 rounded-md font-semibold shrink-0 inline-flex items-center gap-1"
                              style={{
                                ...(eingeplant
                                  ? { background: "#DDF0EA", color: COLORS.petrol }
                                  : { background: COLORS.orange, color: "white" }),
                                opacity: einplanenLaeuft && einplanenLaeuft !== `${umfrage.id}:${id}` ? 0.45 : 1,
                              }}
                            >
                              {einplanenLaeuft === `${umfrage.id}:${id}` && <Loader2 size={12} className="animate-spin" />}
                              {einplanenLaeuft === `${umfrage.id}:${id}`
                                ? (eingeplant ? "wird entfernt…" : "wird eingeplant…")
                                : eingeplant ? "✓ eingeplant" : "einplanen"}
                            </button>
                          </div>
                        );
                      })}
                      <p className="text-[10px] text-gray-400">
                        Wer eingeplant wird, erscheint in eurer Spielerplanung und bekommt eine E-Mail.
                      </p>
                      {aushilfen.length > 0 && umfrage.aktiv !== false && (
                        <button
                          onClick={onAnfrageAbschliessen}
                          disabled={abschlussLaeuft}
                          className="mt-1 text-[11px] px-2 py-1 rounded-md font-semibold border"
                          style={{ borderColor: COLORS.petrol, color: COLORS.petrol, opacity: abschlussLaeuft ? 0.5 : 1 }}
                        >
                          {abschlussLaeuft ? "Sende Mails…" : "Anfrage abschließen & alle informieren"}
                        </button>
                      )}
                    </div>
                  )}
                {umfrage.art === "verlegung" && darfMannschaftVerwalten(profil, umfrage.mannschaft_id) && terminAusOption(option) && (
                  <button
                    onClick={() => onTerminAnsetzen?.(umfrage, terminAusOption(option), option)}
                    className="text-[11px] font-semibold mt-1 underline"
                    style={{ color: COLORS.konflikt }}
                  >
                    Diesen Termin ansetzen
                  </button>
                )}
              </div>
            );
          })}
          <p className="text-xs text-gray-400 pt-1">{gesamtStimmen} Stimme(n) insgesamt</p>
          {kannAendern && (
            <button
              onClick={() => { setAuswahl(eigeneAntwort?.ausgewaehlte_optionen ?? []); setAendern(true); }}
              className="text-xs font-semibold underline"
              style={{ color: COLORS.petrol }}
            >
              Meine Antwort ändern
            </button>
          )}
          {adminBearbeitet && (
            <div className="mt-3 p-3 rounded-md space-y-3" style={{ background: "#FBE2DA" }}>
              <p className="text-xs font-semibold" style={{ color: COLORS.orangeDeep }}>
                Antworten ändern (Administrator) — tippe auf die gewünschte Antwort eines Spielers.
              </p>
              {(zielIds.length > 0 ? zielIds : spielerListe.map((sp) => sp.id)).map((id) => {
                const person = spielerListe.find((sp) => sp.id === id);
                if (!person) return null;
                const aktuelle = antworten.find((a) => a.spieler_id === id)?.ausgewaehlte_optionen ?? [];
                const laeuft = fremdLaeuft === id;
                return (
                  <div key={id}>
                    <p className="text-xs mb-1 flex items-center gap-1.5">
                      <Avatar person={person} groesse={18} />
                      <span className="font-medium">{person.vorname} {person.nachname}</span>
                      {aktuelle.length === 0 && <span className="text-gray-500">· noch keine Antwort</span>}
                      {laeuft && <Loader2 size={12} className="animate-spin" />}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {umfrage.optionen.map((option, i) => (
                        <button
                          key={i}
                          disabled={Boolean(fremdLaeuft)}
                          onClick={() => fremdeAntwortSetzen(id, i, aktuelle)}
                          className="text-xs px-2.5 py-1 rounded-full border"
                          style={aktuelle.includes(i)
                            ? { background: COLORS.orangeDeep, color: "white", borderColor: COLORS.orangeDeep }
                            : { background: "#fff", color: COLORS.anthracite }}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              <p className="text-[10px] text-gray-500">
                Es geht keine E-Mail raus. Der Schreibschutz greift nach fünf Minuten ohne Änderung wieder von selbst.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {umfrage.optionen.map((option, i) => (
            <label key={i} className="flex items-center gap-2 text-sm p-2 rounded-md border cursor-pointer" style={auswahl.includes(i) ? { borderColor: COLORS.orange, background: "#FCEEE7" } : {}}>
              <input type={umfrage.mehrfachauswahl ? "checkbox" : "radio"} checked={auswahl.includes(i)} onChange={() => toggle(i)} />
              {option}
            </label>
          ))}
          <div className="flex items-center gap-2 mt-2">
            <button
              onClick={abschicken}
              disabled={auswahl.length === 0 || abstimmenLaeuft}
              className="px-4 py-2 rounded-md text-white text-sm font-semibold"
              style={{ background: COLORS.orange, opacity: auswahl.length === 0 || abstimmenLaeuft ? 0.5 : 1 }}
            >
              {abstimmenLaeuft ? "Speichere…" : aendern ? "Änderung speichern" : "Abstimmen"}
            </button>
            {aendern && (
              <button onClick={() => setAendern(false)} className="px-3 py-2 rounded-md text-sm border">
                Abbrechen
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Nachrichten ---------- */

function Nachrichten({ profil, zielSpielerId }) {
  const [spielerListe, setSpielerListe] = useState([]);
  const [mannschaften, setMannschaften] = useState([]);
  const [nachrichten, setNachrichten] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [partnerId, setPartnerId] = useState(zielSpielerId ?? null);
  const [entwurf, setEntwurf] = useState("");
  const [sendenLadend, setSendenLadend] = useState(false);
  const [mannschaftsFilter, setMannschaftsFilter] = useState("alle");
  const [bearbeiteNachricht, setBearbeiteNachricht] = useState(null);
  const [bearbeitungsText, setBearbeitungsText] = useState("");
  const [smileysOffen, setSmileysOffen] = useState(false); // "alle" | "unzugeordnet" | mannschaftId

  async function laden() {
    setLadend(true);
    const [{ data: spielerDaten }, { data: nachrichtenDaten }, { data: mannschaftenDaten }] = await Promise.all([
      supabase.from("profiles").select("id, vorname, nachname, mannschaft_id, avatar_url").neq("id", profil.id).order("nachname"),
      supabase.from("nachrichten").select("*").or(`von_id.eq.${profil.id},an_id.eq.${profil.id}`).order("gesendet_am"),
      supabase.from("mannschaften").select("id, name, hierarchie_stufe"),
    ]);
    setSpielerListe(spielerDaten ?? []);
    setNachrichten(nachrichtenDaten ?? []);
    setMannschaften(sortiereMannschaften(mannschaftenDaten));
    setLadend(false);
  }

  useEffect(() => { laden(); }, []);

  useEffect(() => {
    if (zielSpielerId) setPartnerId(zielSpielerId);
  }, [zielSpielerId]);

  // Ungelesene Nachrichten im offenen Gespräch als gelesen markieren
  useEffect(() => {
    if (!partnerId) return;
    const ungelesen = nachrichten.filter((n) => n.von_id === partnerId && n.an_id === profil.id && !n.gelesen);
    if (ungelesen.length === 0) return;
    (async () => {
      await supabase.from("nachrichten").update({ gelesen: true }).in("id", ungelesen.map((n) => n.id));
      setNachrichten((prev) => prev.map((n) => (ungelesen.some((u) => u.id === n.id) ? { ...n, gelesen: true } : n)));
    })();
  }, [partnerId, nachrichten, profil.id]);

  async function senden() {
    if (!entwurf.trim() || !partnerId) return;
    setSendenLadend(true);
    const inhaltZuSenden = entwurf.trim();
    const { error } = await supabase.from("nachrichten").insert({
      von_id: profil.id,
      an_id: partnerId,
      inhalt: inhaltZuSenden,
    });
    setSendenLadend(false);
    if (!error) {
      setEntwurf("");
      laden();
      supabase.functions.invoke("notify-neue-nachricht", {
        body: { empfaengerId: partnerId, absenderName: `${profil.vorname} ${profil.nachname}`, inhalt: inhaltZuSenden },
      }); // bewusst nicht awaited
    }
  }

  function konversationMit(spielerId) {
    return nachrichten.filter((n) => n.von_id === spielerId || n.an_id === spielerId);
  }

  function ungeleseneVon(spielerId) {
    return nachrichten.filter((n) => n.von_id === spielerId && n.an_id === profil.id && !n.gelesen).length;
  }

  if (ladend) return <Leerzustand text="Lade Nachrichten…" />;

  const partner = spielerListe.find((s) => s.id === partnerId);
  const sortiertNachAktivitaet = [...spielerListe].sort((a, b) => {
    const letzteA = konversationMit(a.id).at(-1)?.gesendet_am ?? "";
    const letzteB = konversationMit(b.id).at(-1)?.gesendet_am ?? "";
    return letzteB.localeCompare(letzteA);
  });

  // Gesprächsansicht
  if (partner) {
    const verlauf = konversationMit(partner.id);
    return (
      <div className="bg-white rounded-lg border flex flex-col" style={{ height: "70vh" }}>
        <div className="flex items-center gap-3 p-4 border-b">
          <button onClick={() => setPartnerId(null)} className="text-gray-400 hover:text-gray-600">
            <ArrowLeft size={18} />
          </button>
          <Avatar person={partner} groesse={32} />
          <p className="font-semibold text-sm" style={{ color: COLORS.anthracite }}>{partner.vorname} {partner.nachname}</p>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {verlauf.length === 0 ? (
            <p className="text-sm text-gray-400 text-center mt-8">Noch keine Nachrichten — schreib die erste!</p>
          ) : (
            verlauf.map((n) => {
              const eigene = n.von_id === profil.id;
              return (
                <div key={n.id} className={`flex ${eigene ? "justify-end" : "justify-start"}`}>
                  <div
                    className="max-w-[75%] rounded-lg px-3 py-2 text-sm"
                    style={eigene ? { background: COLORS.orange, color: "white" } : { background: "#F1F1EF", color: COLORS.anthracite }}
                  >
                    {bearbeiteNachricht === n.id ? (
                      <>
                        <textarea
                          value={bearbeitungsText}
                          onChange={(e) => setBearbeitungsText(e.target.value)}
                          rows={3}
                          className="w-full rounded-md px-2 py-1 text-sm text-gray-800 resize-y"
                        />
                        <div className="flex gap-2 mt-1">
                          <button onClick={() => nachrichtSpeichern(n)} className="text-[11px] underline">Speichern</button>
                          <button onClick={() => setBearbeiteNachricht(null)} className="text-[11px] underline opacity-80">Abbrechen</button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="whitespace-pre-wrap break-words">
                          <TextMitLinks text={n.inhalt} farbe={eigene ? "#FFE8DC" : COLORS.petrol} />
                        </p>
                        <p className="text-[10px] mt-1 opacity-70 flex items-center gap-2 flex-wrap">
                          <span>{new Date(n.gesendet_am).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                          {n.bearbeitet_am && <span>· bearbeitet</span>}
                          {eigene && (
                            <>
                              <button
                                onClick={() => { setBearbeiteNachricht(n.id); setBearbeitungsText(n.inhalt); }}
                                className="underline"
                              >
                                bearbeiten
                              </button>
                              <button onClick={() => nachrichtLoeschen(n)} className="underline">löschen</button>
                            </>
                          )}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
        <p className="text-[11px] text-gray-400 px-3 pt-3 flex items-start gap-1.5">
          <Mail size={12} className="mt-0.5 shrink-0" />
          <span>{partner.vorname} bekommt eine E-Mail, dass eine neue Nachricht wartet — höchstens einmal pro Stunde.</span>
        </p>
        {smileysOffen && (
          <div className="px-3 pb-2 flex flex-wrap gap-1">
            {SMILEYS.map((zeichen) => (
              <button
                key={zeichen}
                onClick={() => { setEntwurf((vorher) => vorher + zeichen); setSmileysOffen(false); }}
                className="text-xl w-9 h-9 rounded-md hover:bg-gray-100"
              >
                {zeichen}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 p-3 border-t">
          <button
            onClick={() => setSmileysOffen((o) => !o)}
            className="w-10 h-10 rounded-md border shrink-0 text-xl"
            title="Smiley einfügen"
          >
            🙂
          </button>
          <textarea
            value={entwurf}
            onChange={(e) => setEntwurf(e.target.value)}
            onKeyDown={(e) => {
              // Enter sendet, Umschalt+Enter macht einen Absatz
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                senden();
              }
            }}
            rows={3}
            placeholder="Nachricht schreiben… (Enter sendet, Umschalt+Enter für neue Zeile)"
            className="flex-1 border rounded-md px-3 py-2 text-sm resize-y min-h-[72px] max-h-[40vh]"
          />
          <button
            onClick={senden}
            disabled={sendenLadend || !entwurf.trim()}
            className="w-10 h-10 rounded-md flex items-center justify-center text-white shrink-0"
            style={{ background: COLORS.orange, opacity: sendenLadend || !entwurf.trim() ? 0.5 : 1 }}
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    );
  }

  async function nachrichtSpeichern(nachricht) {
    const text = bearbeitungsText.trim();
    if (!text) return;
    const { error } = await supabase
      .from("nachrichten")
      .update({ inhalt: text, bearbeitet_am: new Date().toISOString() })
      .eq("id", nachricht.id);
    if (error) return;
    setBearbeiteNachricht(null);
    setBearbeitungsText("");
    laden();
  }

  async function nachrichtLoeschen(nachricht) {
    if (!window.confirm("Diese Nachricht wirklich löschen? Sie verschwindet auch beim Empfänger.")) return;
    const { error } = await supabase.from("nachrichten").delete().eq("id", nachricht.id);
    if (error) return;
    laden();
  }

  // Übersicht aller Spieler / Unterhaltungen — nach Mannschaften gruppiert
  function spielerZeile(s) {
    const letzte = konversationMit(s.id).at(-1);
    const ungelesen = ungeleseneVon(s.id);
    return (
      <button
        key={s.id}
        onClick={() => setPartnerId(s.id)}
        className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50"
      >
        <Avatar person={s} groesse={40} />
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm" style={{ color: COLORS.anthracite }}>{s.vorname} {s.nachname}</p>
          <p className="text-xs text-gray-400 truncate">{letzte ? letzte.inhalt : "Noch keine Nachrichten"}</p>
        </div>
        {ungelesen > 0 && (
          <span className="text-white text-[10px] px-1.5 py-0.5 rounded-full shrink-0" style={{ background: COLORS.orange }}>
            {ungelesen}
          </span>
        )}
      </button>
    );
  }

  const gefilterteSpieler =
    mannschaftsFilter === "alle" ? sortiertNachAktivitaet
    : mannschaftsFilter === "unzugeordnet" ? sortiertNachAktivitaet.filter((s) => !s.mannschaft_id)
    : sortiertNachAktivitaet.filter((s) => s.mannschaft_id === mannschaftsFilter);

  // Bei "Alle" zusätzlich mit Zwischenüberschriften je Mannschaft gruppieren
  const gruppen =
    mannschaftsFilter === "alle"
      ? [
          ...mannschaften.map((m) => ({
            id: m.id,
            name: m.name,
            spieler: sortiertNachAktivitaet.filter((s) => s.mannschaft_id === m.id),
          })),
          { id: "unzugeordnet", name: "Nicht zugewiesen", spieler: sortiertNachAktivitaet.filter((s) => !s.mannschaft_id) },
        ].filter((g) => g.spieler.length > 0)
      : null;

  const filterKnopf = (wert, beschriftung) => (
    <button
      key={wert}
      onClick={() => setMannschaftsFilter(wert)}
      className="px-3 py-1.5 rounded-full text-xs font-semibold"
      style={mannschaftsFilter === wert ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}
    >
      {beschriftung}
    </button>
  );

  return (
    <div className="max-w-xl space-y-3">
      {mannschaften.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {filterKnopf("alle", "Alle")}
          {mannschaften.map((m) => filterKnopf(m.id, m.name))}
          {spielerListe.some((s) => !s.mannschaft_id) && filterKnopf("unzugeordnet", "Nicht zugewiesen")}
        </div>
      )}

      {(() => {
        // Zuletzt geschrieben — schneller Einstieg ohne Suchen in der Liste
        const letzte = sortiertNachAktivitaet
          .filter((s) => konversationMit(s.id).length > 0)
          .slice(0, 3);
        if (letzte.length === 0) return null;
        return (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2 px-1">Zuletzt geschrieben</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {letzte.map((s) => {
                const ungelesen = ungeleseneVon(s.id);
                return (
                  <button
                    key={s.id}
                    onClick={() => setPartnerId(s.id)}
                    className="bg-white rounded-lg border p-3 flex flex-col items-center gap-1 min-w-[92px] relative"
                  >
                    <Avatar person={s} groesse={40} />
                    <span className="text-[11px] text-center leading-tight" style={{ color: COLORS.anthracite }}>
                      {s.vorname}
                    </span>
                    {ungelesen > 0 && (
                      <span
                        className="absolute top-1 right-1 text-white text-[9px] px-1.5 rounded-full"
                        style={{ background: COLORS.orange }}
                      >
                        {ungelesen}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {spielerListe.length === 0 ? (
        <Leerzustand text="Keine anderen Spieler vorhanden." />
      ) : gruppen ? (
        gruppen.map((g) => (
          <div key={g.id}>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-1 px-1">{g.name}</p>
            <div className="bg-white rounded-lg border divide-y">{g.spieler.map(spielerZeile)}</div>
          </div>
        ))
      ) : gefilterteSpieler.length === 0 ? (
        <Leerzustand text="Keine Spieler in dieser Mannschaft." />
      ) : (
        <div className="bg-white rounded-lg border divide-y">{gefilterteSpieler.map(spielerZeile)}</div>
      )}
    </div>
  );
}

/* ---------- Einstellungen (Saison-Verwaltung) ---------- */

/* ---------- Datensicherung (nur Admin) ----------
   Liest alle Tabellen aus und legt sie als eine JSON-Datei ab. Gedacht für einen
   Serverumzug oder als Sicherung vor größeren Änderungen.
   Bewusst NICHT enthalten: Anmeldedaten und Passwörter (die liegen in Supabase
   Auth und sind von hier nicht lesbar) sowie hochgeladene Dateien im Speicher.
   Beides muss beim Umzug getrennt mitgenommen werden. */

const BACKUP_TABELLEN = [
  "mannschaften", "profiles", "saisons", "verbands_spiele", "tabelle",
  "spielerplanung_meldungen", "spiel_aufstellungen", "spiel_aushilfen",
  "umfragen", "umfrage_ziele", "umfrage_antworten",
  "news", "nachrichten", "kalender_ereignisse", "mannschaft_info",
  "turniere", "turnier_teilnehmer", "turnier_paare", "turnier_spiele",
  "gegner_spieler", "gegner_einsaetze", "spielberichte", "abwesenheiten",
  "spieler_kontakte", "profilbilder",
  "app_updates", "app_updates_gelesen", "konto_loeschungen",
];

function Datensicherung({ profil }) {
  const [laeuft, setLaeuft] = useState(false);
  const [stand, setStand] = useState(null);
  const [bericht, setBericht] = useState(null);
  const [fehler, setFehler] = useState(null);

  async function sicherungErstellen() {
    setLaeuft(true);
    setFehler(null);
    setBericht(null);

    const daten = {};
    const zusammenfassung = [];
    const probleme = [];

    for (const tabelle of BACKUP_TABELLEN) {
      setStand(tabelle);
      // In Blöcken lesen: Supabase liefert je Abfrage höchstens 1000 Zeilen
      const alle = [];
      let ab = 0;
      let weiter = true;
      while (weiter) {
        const { data, error } = await supabase.from(tabelle).select("*").range(ab, ab + 999);
        if (error) {
          probleme.push(`${tabelle}: ${error.message}`);
          weiter = false;
          break;
        }
        alle.push(...(data ?? []));
        weiter = (data?.length ?? 0) === 1000;
        ab += 1000;
      }
      if (!probleme.some((p) => p.startsWith(`${tabelle}:`))) {
        daten[tabelle] = alle;
        zusammenfassung.push(`${tabelle}: ${alle.length}`);
      }
    }

    const inhalt = {
      erstellt_am: new Date().toISOString(),
      erstellt_von: `${profil.vorname} ${profil.nachname}`,
      hinweis: "Sicherung der Datenbank der TTV 97 Kamenz Mannschafts-App. Ohne Anmeldedaten und ohne hochgeladene Dateien.",
      version: 1,
      tabellen: daten,
    };

    const blob = new Blob([JSON.stringify(inhalt, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const datum = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `TTV97-Kamenz_Sicherung_${datum}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);

    setLaeuft(false);
    setStand(null);
    setBericht({ zeilen: zusammenfassung, probleme });
  }

  if (!profil.ist_admin) return null;

  return (
    <div className="bg-white rounded-lg border p-5">
      <SectionLabel icon={Shield}>Datensicherung</SectionLabel>
      <p className="text-sm text-gray-600 mt-3">
        Legt den gesamten Datenbestand als eine JSON-Datei ab — für einen Umzug auf einen anderen
        Server oder als Sicherung vor größeren Änderungen.
      </p>

      <button
        onClick={sicherungErstellen}
        disabled={laeuft}
        className="mt-4 px-4 py-2 rounded-md text-white text-sm font-semibold"
        style={{ background: COLORS.orange, opacity: laeuft ? 0.6 : 1 }}
      >
        {laeuft ? `Lese ${stand ?? "Daten"}…` : "Sicherung herunterladen"}
      </button>

      {fehler && <p className="text-xs mt-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}

      {bericht && (
        <div className="mt-4 text-xs text-gray-500 space-y-2">
          <p style={{ color: COLORS.petrol }}>Datei wurde erstellt.</p>
          <p className="leading-relaxed">{bericht.zeilen.join(" · ")}</p>
          {bericht.probleme.length > 0 && (
            <p style={{ color: COLORS.orangeDeep }}>
              Nicht gelesen: {bericht.probleme.join(" · ")}
            </p>
          )}
        </div>
      )}

      <div className="mt-4 p-3 rounded-md text-xs text-gray-600" style={{ background: "#F5F5F2" }}>
        <p className="font-semibold mb-1" style={{ color: COLORS.anthracite }}>Was die Datei nicht enthält</p>
        <p className="leading-relaxed">
          Anmeldedaten und Passwörter liegen in der Benutzerverwaltung von Supabase und sind von hier
          nicht lesbar. Ebenso fehlen hochgeladene Dateien wie Profilbilder und PDF-Anhänge — die liegen
          im Dateispeicher. Beides musst du bei einem Umzug getrennt mitnehmen, über die Supabase-CLI
          oder einen Datenbank-Dump.
        </p>
      </div>
    </div>
  );
}

/* ---------- Nutzungsstatistik (nur Admin) ----------
   Bewusst nur Summen: Wie viele Leute nutzen die App, wie oft, und welche
   E-Mail-Arten sind eingeschaltet. Keine Auswertung je Person — wer wann
   reinschaut, geht die Mannschaftsführung nichts an. */

function Nutzungsstatistik({ profil }) {
  const [tage, setTage] = useState([]);
  const [spieler, setSpieler] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [pruefung, setPruefung] = useState(null);

  // Testknopf: Ruft die Zählfunktion auf und zeigt das Ergebnis an. Ohne das
  // bliebe ein Rechte- oder Namensproblem unsichtbar, weil der Aufruf beim
  // Start der App im Hintergrund läuft.
  async function zaehlungPruefen() {
    setPruefung({ art: "laeuft", text: "Prüfe…" });
    const { error } = await supabase.rpc("nutzung_zaehlen");
    if (error) {
      setPruefung({ art: "fehler", text: error.message });
      return;
    }
    const { count, error: leseFehler } = await supabase
      .from("app_nutzung")
      .select("*", { count: "exact", head: true });
    if (leseFehler) {
      setPruefung({ art: "fehler", text: `Zählen ging, Lesen nicht: ${leseFehler.message}` });
      return;
    }
    setPruefung({ art: "ok", text: `Zählung funktioniert — ${count} Zeilen in der Tabelle.` });
  }

  useEffect(() => {
    (async () => {
      const vor30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const [{ data: nutzung }, { data: personen }] = await Promise.all([
        supabase.from("app_nutzung").select("spieler_id, tag, aufrufe").gte("tag", vor30),
        supabase.from("profiles").select("*"),
      ]);
      setTage(nutzung ?? []);
      setSpieler(personen ?? []);
      setLadend(false);
    })();
  }, []);

  if (!profil.ist_admin) return null;
  if (ladend) return <div className="bg-white rounded-lg border p-5"><Leerzustand text="Lade Nutzungsdaten…" /></div>;

  const heute = new Date();
  const seit = (tageZurueck) => new Date(heute.getTime() - tageZurueck * 86400000).toISOString().slice(0, 10);

  const imZeitraum = (tageZurueck) => tage.filter((t) => t.tag >= seit(tageZurueck));
  const aktive = (tageZurueck) => new Set(imZeitraum(tageZurueck).map((t) => t.spieler_id)).size;
  const aufrufe = (tageZurueck) => imZeitraum(tageZurueck).reduce((summe, t) => summe + (t.aufrufe ?? 0), 0);

  // Letzte 14 Tage als kleines Balkenbild
  const verlauf = Array.from({ length: 14 }, (_, i) => {
    const tag = new Date(heute.getTime() - (13 - i) * 86400000).toISOString().slice(0, 10);
    const zeilen = tage.filter((t) => t.tag === tag);
    return {
      tag,
      personen: new Set(zeilen.map((z) => z.spieler_id)).size,
      aufrufe: zeilen.reduce((s, z) => s + (z.aufrufe ?? 0), 0),
    };
  });
  const hoechster = Math.max(1, ...verlauf.map((v) => v.aufrufe));

  const mitZugang = spieler.filter((s) => s.email);

  return (
    <div className="bg-white rounded-lg border p-5">
      <SectionLabel icon={TrendingUp}>Nutzung</SectionLabel>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
        {[
          { wert: aktive(7), titel: "aktiv (7 Tage)" },
          { wert: aktive(30), titel: "aktiv (30 Tage)" },
          { wert: aufrufe(7), titel: "Aufrufe (7 Tage)" },
          { wert: aufrufe(30), titel: "Aufrufe (30 Tage)" },
        ].map((k) => (
          <div key={k.titel} className="p-3 rounded-md" style={{ background: COLORS.paper }}>
            <p className="text-xl font-bold" style={{ color: COLORS.anthracite, fontFamily: "Oswald, sans-serif" }}>{k.wert}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">{k.titel}</p>
          </div>
        ))}
      </div>

      <p className="text-xs text-gray-500 mt-4 mb-2">
        Von {spieler.length} Spielern haben {aktive(30)} die App in den letzten 30 Tagen geöffnet.
      </p>

      <p className="text-xs text-gray-500 mt-5 mb-2">Letzte 14 Tage</p>
      <div className="flex items-end gap-1 h-20">
        {verlauf.map((v) => (
          <div key={v.tag} className="flex-1 flex flex-col items-center gap-1" title={`${formatDatum(v.tag)}: ${v.aufrufe} Aufrufe von ${v.personen} Personen`}>
            <div
              className="w-full rounded-sm"
              style={{ height: `${Math.round((v.aufrufe / hoechster) * 100)}%`, minHeight: v.aufrufe > 0 ? 3 : 1, background: v.aufrufe > 0 ? COLORS.petrol : "#E5E3DD" }}
            />
            <span className="text-[9px] text-gray-400">{v.tag.slice(8)}</span>
          </div>
        ))}
      </div>

      <p className="text-xs text-gray-500 mt-6 mb-2">E-Mail-Benachrichtigungen</p>
      <div className="space-y-2">
        {EMAIL_ARTEN.map((art) => {
          // Für Mannschaftsführung gedachte Arten nur auf diesen Kreis beziehen
          const betroffene = art.nurLeitung
            ? mitZugang.filter((s) => s.ist_admin || istTeamLeiter(s))
            : mitZugang;
          if (betroffene.length === 0) return null;
          const an = betroffene.filter((s) => s[art.feld] !== false).length;
          const anteil = Math.round((an / betroffene.length) * 100);
          return (
            <div key={art.feld} className="flex items-center gap-3 text-xs">
              <span className="flex-1 min-w-0 truncate">{art.titel}</span>
              <div className="w-28 h-2 rounded-full overflow-hidden" style={{ background: "#EDEDEA" }}>
                <div className="h-full rounded-full" style={{ width: `${anteil}%`, background: COLORS.petrol }} />
              </div>
              <span className="w-20 text-right text-gray-500 tabular-nums">
                {an}/{betroffene.length} · {anteil}%
              </span>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-gray-400 mt-5 leading-relaxed">
        Gezählt wird nur, wie oft die App an einem Tag geöffnet wurde. Keine Seitenaufrufe, keine
        Verweildauer, keine Auswertung einzelner Personen.
      </p>

      <div className="mt-4 pt-4 border-t">
        <button
          onClick={zaehlungPruefen}
          className="text-xs px-3 py-2 rounded-md border font-semibold"
          style={{ color: COLORS.petrol }}
        >
          Zählung prüfen
        </button>
        {pruefung && (
          <p
            className="text-xs mt-2 leading-relaxed"
            style={{ color: pruefung.art === "fehler" ? COLORS.orangeDeep : pruefung.art === "ok" ? COLORS.petrol : "#6B6B66" }}
          >
            {pruefung.text}
          </p>
        )}
      </div>
    </div>
  );
}

function Einstellungen({ profil, onProfilGeaendert }) {
  const [telefonHandy, setTelefonHandy] = useState(profil.telefon_handy ?? "");
  const [telefonFestnetz, setTelefonFestnetz] = useState(profil.telefon_festnetz ?? "");
  const [kontaktSichtbar, setKontaktSichtbar] = useState(profil.kontakt_sichtbar ?? false);
  const [gespeichert, setGespeichert] = useState(false);
  const [speichernLadend, setSpeichernLadend] = useState(false);

  async function kontaktdatenSpeichern() {
    setSpeichernLadend(true);
    const { error } = await supabase
      .from("profiles")
      .update({ telefon_handy: telefonHandy || null, telefon_festnetz: telefonFestnetz || null, kontakt_sichtbar: kontaktSichtbar })
      .eq("id", profil.id);
    setSpeichernLadend(false);
    if (!error) {
      setGespeichert(true);
      onProfilGeaendert?.({ ...profil, telefon_handy: telefonHandy, telefon_festnetz: telefonFestnetz, kontakt_sichtbar: kontaktSichtbar });
      setTimeout(() => setGespeichert(false), 2000);
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="bg-white rounded-lg border p-5">
        <SectionLabel icon={Users}>Meine Kontaktdaten</SectionLabel>
        <label className="block text-xs text-gray-500 mb-1">Handynummer</label>
        <input value={telefonHandy} onChange={(e) => setTelefonHandy(e.target.value)} placeholder="z. B. 0152 12345678" className="w-full border rounded-md px-3 py-2 text-sm mb-3" />
        <label className="block text-xs text-gray-500 mb-1">Festnetznummer</label>
        <input value={telefonFestnetz} onChange={(e) => setTelefonFestnetz(e.target.value)} placeholder="z. B. 03578 123456" className="w-full border rounded-md px-3 py-2 text-sm mb-3" />
        <label className="flex items-center gap-2 text-sm mb-4">
          <input type="checkbox" checked={kontaktSichtbar} onChange={(e) => setKontaktSichtbar(e.target.checked)} />
          Telefonnummer und E-Mail für andere Spieler im Kader sichtbar machen
        </label>
        {gespeichert && <p className="text-xs mb-2" style={{ color: COLORS.petrol }}>Gespeichert ✓</p>}
        <button onClick={kontaktdatenSpeichern} disabled={speichernLadend} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: speichernLadend ? 0.6 : 1 }}>
          {speichernLadend ? "Speichere…" : "Speichern"}
        </button>
      </div>

      <ProfilbildEinstellungen profil={profil} onProfilGeaendert={onProfilGeaendert} />

      <KalenderAbo profil={profil} onProfilGeaendert={onProfilGeaendert} />

      <EmailEinstellungen profil={profil} onProfilGeaendert={onProfilGeaendert} />

      <SchichtplanEinstellungen profil={profil} onProfilGeaendert={onProfilGeaendert} />

      <div className="bg-white rounded-lg border p-5">
        <SectionLabel icon={GraduationCap}>Einführung</SectionLabel>
        <p className="text-xs text-gray-500 mb-3">
          Die Einführung wird laufend erweitert, wenn neue Funktionen dazukommen. Du kannst sie dir jederzeit noch einmal ansehen.
        </p>
        <button
          onClick={() => onProfilGeaendert?.({ ...profil, onboarding_gesehen: false })}
          className="px-4 py-2 rounded-md text-sm font-semibold border"
          style={{ borderColor: COLORS.petrol, color: COLORS.petrol }}
        >
          Einführung noch einmal ansehen
        </button>
      </div>

      <PasswortAendern profil={profil} />

      <KontoKuendigung profil={profil} />

      {profil.ist_admin && <AenderungshinweisVerwaltung />}

      <Nutzungsstatistik profil={profil} />

      <Datensicherung profil={profil} />
    </div>
  );
}

/* ---------- Profilbild hochladen ---------- */

function ProfilbildEinstellungen({ profil, onProfilGeaendert }) {
  const [ladend, setLadend] = useState(false);
  const [fehler, setFehler] = useState(null);
  const dateiFeld = useRef(null);

  // Vor dem Hochladen verkleinern: aus einem 4-MB-Handyfoto wird so ein
  // quadratischer Ausschnitt von rund 40 KB.
  function verkleinern(datei) {
    return new Promise((fertig, fehlgeschlagen) => {
      const leser = new FileReader();
      leser.onerror = () => fehlgeschlagen(new Error("Datei konnte nicht gelesen werden."));
      leser.onload = () => {
        const bild = new Image();
        bild.onerror = () => fehlgeschlagen(new Error("Das ist kein gültiges Bild."));
        bild.onload = () => {
          const kante = Math.min(bild.width, bild.height);
          const ziel = 400;
          const flaeche = document.createElement("canvas");
          flaeche.width = ziel;
          flaeche.height = ziel;
          const stift = flaeche.getContext("2d");
          // Mittigen quadratischen Ausschnitt nehmen
          stift.drawImage(bild, (bild.width - kante) / 2, (bild.height - kante) / 2, kante, kante, 0, 0, ziel, ziel);
          flaeche.toBlob((b) => (b ? fertig(b) : fehlgeschlagen(new Error("Umwandlung fehlgeschlagen."))), "image/jpeg", 0.85);
        };
        bild.src = leser.result;
      };
      leser.readAsDataURL(datei);
    });
  }

  async function hochladen(e) {
    const datei = e.target.files?.[0];
    if (!datei) return;
    setFehler(null);
    setLadend(true);
    try {
      const verkleinert = await verkleinern(datei);
      const pfad = `${profil.id}/profilbild.jpg`;
      const { error: ladeFehler } = await supabase.storage
        .from("profilbilder")
        .upload(pfad, verkleinert, { upsert: true, contentType: "image/jpeg" });
      if (ladeFehler) throw ladeFehler;

      const { data: { publicUrl } } = supabase.storage.from("profilbilder").getPublicUrl(pfad);
      // Zeitstempel anhängen, damit der Browser das neue Bild nicht aus dem Zwischenspeicher holt
      const adresse = `${publicUrl}?v=${Date.now()}`;
      const { error: profilFehler } = await supabase.from("profiles").update({ avatar_url: adresse }).eq("id", profil.id);
      if (profilFehler) throw profilFehler;
      onProfilGeaendert?.({ ...profil, avatar_url: adresse });
    } catch (f) {
      setFehler(f.message ?? String(f));
    }
    setLadend(false);
    if (dateiFeld.current) dateiFeld.current.value = "";
  }

  async function entfernen() {
    setFehler(null);
    setLadend(true);
    await supabase.storage.from("profilbilder").remove([`${profil.id}/profilbild.jpg`]);
    const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", profil.id);
    setLadend(false);
    if (error) return setFehler(error.message);
    onProfilGeaendert?.({ ...profil, avatar_url: null });
  }

  return (
    <div className="bg-white rounded-lg border p-5">
      <SectionLabel icon={Users}>Mein Profilbild</SectionLabel>
      <p className="text-xs text-gray-500 mb-4">
        Dein Bild erscheint im Kader, im Nachrichten-Postfach und oben rechts in der App. Ohne Bild werden weiterhin deine Initialen angezeigt.
      </p>
      <div className="flex items-center gap-4">
        <Avatar person={profil} groesse={72} />
        <div className="flex flex-col gap-2">
          <input ref={dateiFeld} type="file" accept="image/*" onChange={hochladen} className="hidden" />
          <button
            onClick={() => dateiFeld.current?.click()}
            disabled={ladend}
            className="px-4 py-2 rounded-md text-white text-sm font-semibold"
            style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}
          >
            {ladend ? "Lade hoch…" : profil.avatar_url ? "Bild ändern" : "Bild auswählen"}
          </button>
          {profil.avatar_url && (
            <button onClick={entfernen} disabled={ladend} className="text-xs text-gray-500 underline text-left">
              Bild entfernen
            </button>
          )}
        </div>
      </div>
      {fehler && <p className="text-xs mt-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
    </div>
  );
}

/* ---------- Kalender-Abo ----------
   Statt eines einmaligen Exports kann jeder Spieler seinen Kalender dauerhaft
   mit der App verbinden. Verlegungen und neue Termine landen dann von selbst
   im Handy-Kalender. Der Zugang läuft über einen persönlichen, zufälligen
   Schlüssel in der Adresse — jederzeit widerrufbar. */

const KALENDER_FEED_BASIS = `${SUPABASE_URL}/functions/v1/kalender-feed`;

function KalenderAbo({ profil, onProfilGeaendert }) {
  const [ladend, setLadend] = useState(false);
  const [kopiert, setKopiert] = useState(false);
  const [fehler, setFehler] = useState(null);

  const token = profil.kalender_token;
  const adresse = token ? `${KALENDER_FEED_BASIS}?token=${token}` : null;
  const webcalAdresse = adresse ? adresse.replace(/^https:/, "webcal:") : null;

  async function tokenSetzen(neuerWert) {
    setFehler(null);
    setLadend(true);
    const { error } = await supabase.from("profiles").update({ kalender_token: neuerWert }).eq("id", profil.id);
    setLadend(false);
    if (error) return setFehler(error.message);
    onProfilGeaendert?.({ ...profil, kalender_token: neuerWert });
  }

  async function kopieren() {
    try {
      await navigator.clipboard.writeText(adresse);
      setKopiert(true);
      setTimeout(() => setKopiert(false), 2000);
    } catch {
      setFehler("Kopieren hat nicht geklappt — bitte die Adresse von Hand markieren.");
    }
  }

  return (
    <div className="bg-white rounded-lg border p-5">
      <SectionLabel icon={CalendarPlus}>Kalender-Abo</SectionLabel>
      <p className="text-xs text-gray-500 mb-3">
        Verbinde deinen Handy-Kalender dauerhaft mit der App: Spiele deiner Mannschaft und Vereinstermine
        erscheinen dann automatisch — auch wenn ein Spiel später verlegt wird. Anders als beim einmaligen
        Herunterladen musst du nichts nachpflegen.
      </p>

      {adresse ? (
        <>
          <div className="p-2 rounded-md border text-[11px] font-mono break-all mb-3" style={{ background: COLORS.paper }}>
            {adresse}
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            <a
              href={webcalAdresse}
              className="px-4 py-2 rounded-md text-white text-sm font-semibold"
              style={{ background: COLORS.orange }}
            >
              Jetzt abonnieren
            </a>
            <button onClick={kopieren} className="px-4 py-2 rounded-md text-sm border">
              {kopiert ? "Kopiert ✓" : "Adresse kopieren"}
            </button>
            <button
              onClick={() => tokenSetzen(crypto.randomUUID())}
              disabled={ladend}
              className="px-4 py-2 rounded-md text-sm border"
              title="Erzeugt eine neue Adresse — bestehende Abos hören auf zu funktionieren"
            >
              Adresse erneuern
            </button>
            <button
              onClick={() => tokenSetzen(null)}
              disabled={ladend}
              className="px-4 py-2 rounded-md text-sm border"
              style={{ color: COLORS.orangeDeep }}
            >
              Abo abschalten
            </button>
          </div>
          <details className="text-xs text-gray-500">
            <summary className="cursor-pointer font-medium">So richtest du es ein</summary>
            <ul className="mt-2 space-y-1 list-disc pl-4">
              <li><strong>iPhone:</strong> Auf „Jetzt abonnieren" tippen und bestätigen. Falls nichts passiert: Einstellungen → Apps → Kalender → Accounts → Account hinzufügen → Andere → Kalenderabo, dann die Adresse einfügen.</li>
              <li><strong>Android / Google:</strong> Auf calendar.google.com → Weitere Kalender → Per URL → Adresse einfügen. Über die Handy-App geht es leider nicht.</li>
              <li><strong>Outlook:</strong> Kalender → Kalender hinzufügen → Aus dem Internet abonnieren.</li>
            </ul>
            <p className="mt-2">
              <strong>Woran du erkennst, dass es geklappt hat:</strong> Der Kalender „TTV 97 Kamenz" steht in
              deiner Kalenderliste unter <em>Abonniert</em>, und die Spiele lassen sich nicht bearbeiten oder
              löschen. Landen die Termine dagegen in deinem privaten Kalender und sind änderbar, war es der
              einmalige Export statt des Abos.
            </p>
            <p className="mt-2">
              Kalender fragen die Adresse meist alle paar Stunden ab — Änderungen erscheinen also nicht sofort.
              Behandle die Adresse wie ein Passwort: Wer sie hat, sieht deine Termine. Über „Adresse erneuern" wird sie ungültig.
            </p>
          </details>
        </>
      ) : (
        <button
          onClick={() => tokenSetzen(crypto.randomUUID())}
          disabled={ladend}
          className="px-4 py-2 rounded-md text-white text-sm font-semibold"
          style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}
        >
          {ladend ? "Erstelle…" : "Kalender-Abo einrichten"}
        </button>
      )}
      {fehler && <p className="text-xs mt-2" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
    </div>
  );
}

/* ---------- E-Mail-Benachrichtigungen ---------- */

const EMAIL_ARTEN = [
  { feld: "email_umfragen", titel: "Neue Umfragen", text: "Wenn eine Umfrage startet, die dich betrifft — auch Aushilfe-Anfragen und Terminvorschläge zur Spielverlegung." },
  { feld: "email_nachrichten", titel: "Neue Nachrichten", text: "Wenn dir jemand im Postfach schreibt. Höchstens eine Mail pro Stunde und Absender." },
  { feld: "email_termine", titel: "Neue Termine", text: "Wenn ein Training, Spiel oder anderer Termin für deine Mannschaft angelegt wird." },
  { feld: "email_spielplan", titel: "Erinnerung an meine Rückmeldung", text: "Erinnerung ab drei Wochen vor einem Spiel, solange du nicht eingetragen hast, ob du kannst. Höchstens alle sechs Tage und nie am Vortag." },
  { feld: "email_zusagenwarnung", titel: "Warnung bei zu wenigen Zusagen", nurLeitung: true, text: "Nur für die Mannschaftsführung: Übersicht, wenn für ein anstehendes Spiel zu wenige Spieler zugesagt haben." },
  { feld: "email_aufstellung", titel: "Spielaufstellung", text: "Nachricht, wenn du für ein Spiel aufgestellt wurdest — mit Reihenfolge und Doppelpaaren." },
  { feld: "email_neuigkeiten", titel: "Neuigkeiten und Spielberichte", text: "Wenn ein Beitrag unter \"Neuigkeiten aus dem Verein\" oder ein neuer Spielbericht veröffentlicht wird." },
  { feld: "email_updates", titel: "Updates zur App", text: "Nur bei größeren Neuerungen oder wichtigen Änderungen an der App. Kleine Änderungen erscheinen nur als Hinweis in der App, nicht per Mail." },
];

function EmailEinstellungen({ profil, onProfilGeaendert }) {
  // "Updates zur App" erscheint erst, wenn es die Spalte in der Datenbank gibt — sonst würde das Speichern scheitern
  const vorhandeneArten = EMAIL_ARTEN.filter((a) => a.feld !== "email_updates" || "email_updates" in profil);
  const [werte, setWerte] = useState(() =>
    Object.fromEntries(vorhandeneArten.map((a) => [a.feld, profil[a.feld] ?? true]))
  );
  const [gespeichert, setGespeichert] = useState(false);
  const [ladend, setLadend] = useState(false);
  const [fehler, setFehler] = useState(null);

  // Die Zusagen-Warnung sieht nur, wer auch tatsächlich aufstellen muss
  const relevanteArten = vorhandeneArten.filter(
    (a) => !a.nurLeitung || profil.ist_admin || istTeamLeiter(profil)
  );

  async function speichern() {
    setFehler(null);
    setLadend(true);
    const { error } = await supabase.from("profiles").update(werte).eq("id", profil.id);
    setLadend(false);
    if (error) return setFehler(error.message);
    onProfilGeaendert?.({ ...profil, ...werte });
    setGespeichert(true);
    setTimeout(() => setGespeichert(false), 2000);
  }

  return (
    <div className="bg-white rounded-lg border p-5">
      <SectionLabel icon={Bell}>E-Mail-Benachrichtigungen</SectionLabel>
      <p className="text-xs text-gray-500 mb-3">
        Die Mails gehen an <span className="font-medium">{profil.email}</span>. Du entscheidest selbst, worüber du informiert wirst.
      </p>
      <div className="space-y-3 mb-4">
        {relevanteArten.map((a) => (
          <label key={a.feld} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={werte[a.feld]}
              onChange={(e) => setWerte({ ...werte, [a.feld]: e.target.checked })}
              className="mt-1"
            />
            <span>
              <span className="font-medium">{a.titel}</span>
              <span className="block text-xs text-gray-500">{a.text}</span>
            </span>
          </label>
        ))}
      </div>
      {fehler && <p className="text-xs mb-2" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
      {gespeichert && <p className="text-xs mb-2" style={{ color: COLORS.petrol }}>Gespeichert ✓</p>}
      <button
        onClick={speichern}
        disabled={ladend}
        className="px-4 py-2 rounded-md text-white text-sm font-semibold"
        style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}
      >
        {ladend ? "Speichere…" : "Speichern"}
      </button>
    </div>
  );
}

/* ---------- Schichtplan im eigenen Profil ---------- */

function SchichtplanEinstellungen({ profil, onProfilGeaendert }) {
  const [aktiv, setAktiv] = useState(Array.isArray(profil.schicht_rotation) && profil.schicht_rotation.length > 0);
  const [rotation, setRotation] = useState(
    Array.isArray(profil.schicht_rotation) && profil.schicht_rotation.length > 0
      ? profil.schicht_rotation
      : ["Frühschicht", "Spätschicht", "Nachtschicht"]
  );
  const [referenzwoche, setReferenzwoche] = useState(profil.schicht_referenzwoche ?? "");
  const [sichtbar, setSichtbar] = useState(profil.schicht_sichtbar ?? false);
  const [hinweis, setHinweis] = useState(profil.schicht_hinweis ?? "");
  const [gespeichert, setGespeichert] = useState(false);
  const [ladend, setLadend] = useState(false);
  const [fehler, setFehler] = useState(null);

  // Vorschau: welche Schicht habe ich in den nächsten Wochen?
  const vorschau = (() => {
    if (!aktiv || !referenzwoche || rotation.length === 0) return [];
    const start = wochenStart(new Date());
    if (!start) return [];
    return Array.from({ length: Math.min(rotation.length, 6) }, (_, i) => {
      const tag = new Date(start);
      tag.setDate(tag.getDate() + i * 7);
      return { tag, schicht: schichtFuerDatum({ schicht_rotation: rotation, schicht_referenzwoche: referenzwoche }, tag) };
    });
  })();

  async function speichern() {
    setFehler(null);
    if (aktiv && !referenzwoche) return setFehler("Bitte die Startwoche angeben, damit die Rotation berechnet werden kann.");
    setLadend(true);
    const werte = aktiv
      ? { schicht_rotation: rotation, schicht_referenzwoche: referenzwoche, schicht_sichtbar: sichtbar, schicht_hinweis: hinweis.trim() || null }
      : { schicht_rotation: null, schicht_referenzwoche: null, schicht_sichtbar: false, schicht_hinweis: null };
    const { error } = await supabase.from("profiles").update(werte).eq("id", profil.id);
    setLadend(false);
    if (error) return setFehler(error.message);
    onProfilGeaendert?.({ ...profil, ...werte });
    setGespeichert(true);
    setTimeout(() => setGespeichert(false), 2000);
  }

  return (
    <div className="bg-white rounded-lg border p-5">
      <SectionLabel icon={Clock}>Mein Schichtplan</SectionLabel>
      <p className="text-xs text-gray-500 mb-3">
        Wenn du im Schichtsystem arbeitest, kannst du deine Rotation hier hinterlegen. In der Spielerplanung
        sieht deine Mannschaft dann direkt bei jedem Spieltag, welche Schicht du in der Woche hast.
      </p>

      <label className="flex items-center gap-2 text-sm mb-3">
        <input type="checkbox" checked={aktiv} onChange={(e) => setAktiv(e.target.checked)} />
        Ich arbeite im Schichtsystem
      </label>

      {aktiv && (
        <>
          <label className="block text-xs text-gray-500 mb-1">Rotation (eine Zeile = eine Woche, danach beginnt sie von vorn)</label>
          <div className="space-y-2 mb-3">
            {rotation.map((wert, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-xs text-gray-400 w-16 shrink-0">Woche {i + 1}</span>
                <select
                  value={wert}
                  onChange={(e) => setRotation(rotation.map((r, idx) => (idx === i ? e.target.value : r)))}
                  className="flex-1 border rounded-md px-3 py-2 text-sm"
                >
                  {SCHICHT_OPTIONEN.map((o) => <option key={o}>{o}</option>)}
                </select>
                {rotation.length > 1 && (
                  <button
                    onClick={() => setRotation(rotation.filter((_, idx) => idx !== i))}
                    className="text-gray-400 hover:text-gray-600 shrink-0"
                    title="Woche entfernen"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            onClick={() => setRotation([...rotation, "Frühschicht"])}
            className="text-xs mb-4 flex items-center gap-1"
            style={{ color: COLORS.petrol }}
          >
            <Plus size={13} /> Woche hinzufügen
          </button>

          <label className="block text-xs text-gray-500 mb-1">
            Startwoche — in dieser Kalenderwoche gilt „Woche 1" ({rotation[0]})
          </label>
          <input
            type="date"
            style={{ minWidth: 0 }}
            value={referenzwoche}
            onChange={(e) => setReferenzwoche(e.target.value)}
            className="w-full border rounded-md px-3 py-2 text-sm mb-1"
          />
          <p className="text-[11px] text-gray-400 mb-3">
            Ein beliebiger Tag aus dieser Woche genügt — gerechnet wird immer ab Montag.
          </p>

          <label className="block text-xs text-gray-500 mb-1">Zusatzhinweis (optional)</label>
          <input
            value={hinweis}
            onChange={(e) => setHinweis(e.target.value)}
            placeholder="z. B. Nachtschicht endet Freitag früh, abends spielbereit"
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
          />

          {vorschau.length > 0 && (
            <div className="mb-3">
              <p className="text-xs text-gray-500 mb-1">Vorschau der nächsten Wochen:</p>
              <div className="flex flex-wrap gap-2">
                {vorschau.map(({ tag, schicht }, i) => {
                  const stil = SCHICHT_STIL[schicht] ?? SCHICHT_STIL["Frei"];
                  return (
                    <span key={i} className="px-2 py-1 rounded-md text-[11px] font-semibold" style={{ background: stil.background, color: stil.color }}>
                      ab {tag.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}: {schicht}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm mb-4">
            <input type="checkbox" checked={sichtbar} onChange={(e) => setSichtbar(e.target.checked)} />
            Meinen Schichtplan für meine Mannschaft sichtbar machen
          </label>
        </>
      )}

      {fehler && <p className="text-xs mb-2" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
      {gespeichert && <p className="text-xs mb-2" style={{ color: COLORS.petrol }}>Gespeichert ✓</p>}
      <button
        onClick={speichern}
        disabled={ladend}
        className="px-4 py-2 rounded-md text-white text-sm font-semibold"
        style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}
      >
        {ladend ? "Speichere…" : "Schichtplan speichern"}
      </button>
    </div>
  );
}

function AenderungshinweisVerwaltung() {
  const [titel, setTitel] = useState("");
  const [beschreibung, setBeschreibung] = useState("");
  const [gespeichert, setGespeichert] = useState(false);
  const [ladend, setLadend] = useState(false);
  const [perMail, setPerMail] = useState(false);
  const [mailInfo, setMailInfo] = useState(null);

  async function anlegen() {
    if (!titel.trim() || !beschreibung.trim()) return;
    if (perMail && !window.confirm("Dieser Hinweis geht zusätzlich als E-Mail an alle Spieler, die Update-Mails nicht abgeschaltet haben. Wirklich senden?\n\nNur bei größeren Neuerungen oder wichtigen Änderungen.")) return;
    setLadend(true);
    setMailInfo(null);
    const { data: neu, error } = await supabase
      .from("app_updates")
      .insert({ titel: titel.trim(), beschreibung: beschreibung.trim() })
      .select("id")
      .single();
    if (!error && perMail && neu?.id) {
      const { data, error: mailFehler } = await supabase.functions.invoke("notify-update", { body: { updateId: neu.id } });
      setMailInfo(
        mailFehler || data?.error
          ? `Der Hinweis ist angelegt, die E-Mail ging aber nicht raus: ${await echteFehlermeldung(mailFehler, data)}`
          : `E-Mail an ${data?.gesendet ?? 0} Personen gesendet.`
      );
    }
    setLadend(false);
    if (!error) {
      setTitel("");
      setBeschreibung("");
      setPerMail(false);
      setGespeichert(true);
      setTimeout(() => setGespeichert(false), 2000);
    }
  }

  return (
    <div className="bg-white rounded-lg border p-5">
      <SectionLabel icon={Sparkles}>Neuen Änderungshinweis anlegen</SectionLabel>
      <p className="text-xs text-gray-500 mb-3">Erscheint als Popup bei allen Spielern, die ihn noch nicht gesehen haben. Eine E-Mail geht nur raus, wenn du sie unten ausdrücklich anhakst.</p>
      <input value={titel} onChange={(e) => setTitel(e.target.value)} placeholder="Titel" className="w-full border rounded-md px-3 py-2 text-sm mb-3" />
      <textarea value={beschreibung} onChange={(e) => setBeschreibung(e.target.value)} placeholder="Beschreibung" rows={3} className="w-full border rounded-md px-3 py-2 text-sm mb-3" />
      <label className="flex items-start gap-2 text-xs text-gray-600 mb-3">
        <input type="checkbox" checked={perMail} onChange={(e) => setPerMail(e.target.checked)} className="mt-0.5" />
        <span>
          <span className="font-medium">Auch per E-Mail senden</span>
          <span className="block text-gray-500">Nur bei größeren Neuerungen oder wichtigen Änderungen. Wer „Updates zur App“ abgeschaltet hat, bekommt keine Mail.</span>
        </span>
      </label>
      {gespeichert && <p className="text-xs mb-2" style={{ color: COLORS.petrol }}>Angelegt ✓</p>}
      {mailInfo && <p className="text-xs mb-2" style={{ color: COLORS.petrol }}>{mailInfo}</p>}
      <button onClick={anlegen} disabled={ladend} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: ladend ? 0.6 : 1 }}>
        {ladend ? "Speichere…" : "Änderungshinweis anlegen"}
      </button>
    </div>
  );
}

/* ---------- Popup: Neue Funktionen ---------- */

function AenderungsPopup({ profil }) {
  const [updates, setUpdates] = useState([]);
  const [sichtbar, setSichtbar] = useState(false);
  const letztePruefungRef = useRef(0);

  async function pruefeUpdates() {
    letztePruefungRef.current = Date.now();
    const [{ data: alle }, { data: gelesen }] = await Promise.all([
      supabase.from("app_updates").select("*").order("erstellt_am", { ascending: false }),
      supabase.from("app_updates_gelesen").select("update_id").eq("spieler_id", profil.id),
    ]);
    const gelesenIds = new Set((gelesen ?? []).map((g) => g.update_id));
    const ungelesen = (alle ?? []).filter((u) => !gelesenIds.has(u.id));
    if (ungelesen.length > 0) {
      setUpdates(ungelesen);
      setSichtbar(true);
    }
  }

  useEffect(() => {
    pruefeUpdates();

    // Erneut prüfen, wenn die Person zur App zurückkehrt (Tab/App wieder sichtbar) —
    // z. B. nach dem Wechsel zu einer anderen App oder Aufwecken des Bildschirms.
    // Mindestabstand von 2 Minuten, damit schnelles Hin- und Herwechseln nicht unnötig oft prüft.
    function beiSichtbarkeitswechsel() {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - letztePruefungRef.current < 2 * 60 * 1000) return;
      pruefeUpdates();
    }

    document.addEventListener("visibilitychange", beiSichtbarkeitswechsel);
    window.addEventListener("focus", beiSichtbarkeitswechsel);
    return () => {
      document.removeEventListener("visibilitychange", beiSichtbarkeitswechsel);
      window.removeEventListener("focus", beiSichtbarkeitswechsel);
    };
  }, [profil.id]);

  async function alsGelesenMarkieren() {
    await supabase.from("app_updates_gelesen").insert(updates.map((u) => ({ update_id: u.id, spieler_id: profil.id })));
    setSichtbar(false);
  }

  if (!sichtbar || updates.length === 0) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div className="bg-white rounded-lg max-w-md w-full p-6 max-h-[80vh] overflow-y-auto">
        <div className="flex items-center gap-2 mb-4">
          <Sparkles size={20} style={{ color: COLORS.orange }} />
          <h3 className="font-bold" style={{ color: COLORS.anthracite, fontFamily: "Oswald, sans-serif" }}>Neu in der App</h3>
        </div>
        <div className="space-y-4 mb-6">
          {updates.map((u) => (
            <div key={u.id}>
              <p className="font-semibold text-sm mb-1" style={{ color: COLORS.anthracite }}>{u.titel}</p>
              <p className="text-sm text-gray-600 whitespace-pre-line">{u.beschreibung}</p>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <button onClick={alsGelesenMarkieren} className="flex-1 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange }}>
            Gelesen
          </button>
          <button onClick={() => setSichtbar(false)} className="flex-1 py-2 rounded-md text-sm border">
            Später
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Turniere ---------- */

function Turniere({ profil }) {
  const [turniere, setTurniere] = useState([]);
  const [mannschaften, setMannschaften] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [ausgewaehlteId, setAusgewaehlteId] = useState(null);
  const [formOffen, setFormOffen] = useState(false);

  const [form, setForm] = useState({
    titel: "", beschreibung: "", datum: "", typ: "einzel", system: "schweizer_system",
    saetzeProSpiel: 5, runden: "", poolA: [], poolB: [], mitUmfrage: true, mitKalender: true, mitRueckspiel: false,
  });
  const [fehler, setFehler] = useState(null);
  const [speichernLadend, setSpeichernLadend] = useState(false);

  async function laden() {
    setLadend(true);
    const [{ data: t }, { data: m }] = await Promise.all([
      supabase.from("turniere").select("*").order("erstellt_am", { ascending: false }),
      supabase.from("mannschaften").select("*"),
    ]);
    setTurniere(t ?? []);
    setMannschaften(sortiereMannschaften(m));
    setLadend(false);
  }

  useEffect(() => { laden(); }, []);

  function toggleTeam(feld, mannschaftId) {
    setForm((f) => ({
      ...f,
      [feld]: f[feld].includes(mannschaftId) ? f[feld].filter((id) => id !== mannschaftId) : [...f[feld], mannschaftId],
    }));
  }

  async function turnierErstellen() {
    setFehler(null);
    if (!form.titel.trim()) return setFehler("Bitte einen Titel eingeben.");
    if (form.typ === "doppel" && (form.poolA.length === 0 || form.poolB.length === 0)) {
      return setFehler("Bitte für beide Pools mindestens eine Mannschaft auswählen.");
    }

    setSpeichernLadend(true);

    const { data: neuesTurnier, error } = await supabase
      .from("turniere")
      .insert({
        titel: form.titel.trim(),
        beschreibung: form.beschreibung.trim() || null,
        typ: form.typ,
        system: form.typ === "doppel" ? "rundenturnier" : form.system,
        datum: form.datum || null,
        saetze_pro_spiel: Number(form.saetzeProSpiel),
        doppel_pool_a: form.typ === "doppel" ? form.poolA : null,
        doppel_pool_b: form.typ === "doppel" ? form.poolB : null,
        mit_rueckspiel: form.typ === "doppel" || form.system === "rundenturnier" ? form.mitRueckspiel : false,
        // Die Rundenzahl wird nur mitgeschickt, wenn eine festgelegt wurde — ohne sie geht es auch ohne die Datenbankänderung
        ...(form.typ === "einzel" && form.system === "schweizer_system" && Number(form.runden) >= 1 ? { runden_gesamt: Math.floor(Number(form.runden)) } : {}),
        erstellt_von: profil.id,
      })
      .select()
      .single();

    if (error) {
      setSpeichernLadend(false);
      return setFehler(`${error.message}${/runden_gesamt/.test(error.message) ? " — bitte zuerst turnier-runden.sql ausführen." : ""}`);
    }

    const updates = {};

    if (form.mitUmfrage) {
      const { data: neueUmfrage } = await supabase
        .from("umfragen")
        .insert({
          titel: `Anmeldung: ${form.titel.trim()}`,
          beschreibung: form.datum ? `Termin: ${formatDatum(form.datum)}` : null,
          optionen: ["Ja, ich spiele mit", "Nein"],
          mehrfachauswahl: false,
          erstellt_von: profil.id,
        })
        .select()
        .single();
      if (neueUmfrage) {
        updates.umfrage_id = neueUmfrage.id;
        supabase.functions.invoke("notify-neue-umfrage", { body: { umfrageId: neueUmfrage.id, titel: neueUmfrage.titel, empfaengerIds: null } });
      }
    }

    if (form.mitKalender && form.datum) {
      const start = new Date(`${form.datum}T09:00`);
      const ende = new Date(start.getTime() + 4 * 60 * 60000);
      const { data: neuerTermin } = await supabase
        .from("kalender_ereignisse")
        .insert({ titel: form.titel.trim(), datum: start.toISOString(), datum_ende: ende.toISOString(), typ: "turnier", erstellt_von: profil.id })
        .select()
        .single();
      if (neuerTermin) updates.kalender_ereignis_id = neuerTermin.id;
    }

    if (Object.keys(updates).length > 0) {
      await supabase.from("turniere").update(updates).eq("id", neuesTurnier.id);
    }

    setSpeichernLadend(false);
    setFormOffen(false);
    setForm({ titel: "", beschreibung: "", datum: "", typ: "einzel", system: "schweizer_system", saetzeProSpiel: 5, runden: "", poolA: [], poolB: [], mitUmfrage: true, mitKalender: true, mitRueckspiel: false });
    laden();
  }

  if (ausgewaehlteId) {
    return <TurnierDetail turnierId={ausgewaehlteId} profil={profil} onZurueck={() => { setAusgewaehlteId(null); laden(); }} />;
  }

  const statusLabel = { anmeldung_offen: "Anmeldung offen", laufend: "Läuft", abgeschlossen: "Abgeschlossen" };
  const statusFarbe = {
    anmeldung_offen: { background: "#DDF0EA", color: COLORS.petrol },
    laufend: { background: "#FBE9DA", color: COLORS.orangeDeep },
    abgeschlossen: { background: "#F1F1EF", color: "#777" },
  };

  return (
    <div className="space-y-4 max-w-2xl">
      {darfTurniereVerwalten(profil) && (
        <div className="bg-white rounded-lg border p-5">
          <div className="flex items-center justify-between mb-2">
            <SectionLabel icon={Trophy}>Neues Turnier</SectionLabel>
            <button onClick={() => setFormOffen((v) => !v)} className="text-xs underline" style={{ color: COLORS.petrol }}>
              {formOffen ? "Einklappen" : "Anlegen"}
            </button>
          </div>

          {formOffen && (
            <div className="space-y-3 mt-3">
              <input placeholder="Titel, z. B. Vereinsmeisterschaft 2027" value={form.titel} onChange={(e) => setForm({ ...form, titel: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
              <textarea placeholder="Beschreibung (optional)" value={form.beschreibung} onChange={(e) => setForm({ ...form, beschreibung: e.target.value })} rows={2} className="w-full border rounded-md px-3 py-2 text-sm" />
              <div>
                <label className="block text-xs text-gray-400 mb-1">Datum (optional)</label>
                <input type="date" style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }} value={form.datum} onChange={(e) => setForm({ ...form, datum: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1">Turnierart</label>
                <div className="flex gap-2">
                  <button onClick={() => setForm({ ...form, typ: "einzel" })} className="flex-1 px-3 py-2 rounded-md text-sm font-semibold" style={form.typ === "einzel" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}>
                    Einzel (alle gegen alle)
                  </button>
                  <button onClick={() => setForm({ ...form, typ: "doppel" })} className="flex-1 px-3 py-2 rounded-md text-sm font-semibold" style={form.typ === "doppel" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}>
                    Doppel (Mannschafts-Mix)
                  </button>
                </div>
              </div>

              {form.typ === "einzel" && (
                <div>
                  <label className="block text-xs text-gray-400 mb-1">System</label>
                  <div className="flex gap-2">
                    <button onClick={() => setForm({ ...form, system: "schweizer_system" })} className="flex-1 px-3 py-2 rounded-md text-sm font-semibold" style={form.system === "schweizer_system" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}>
                      Schweizer System
                    </button>
                    <button onClick={() => setForm({ ...form, system: "rundenturnier" })} className="flex-1 px-3 py-2 rounded-md text-sm font-semibold" style={form.system === "rundenturnier" ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}>
                      Jeder gegen Jeden
                    </button>
                  </div>
                  <p className="text-xs text-gray-400 mt-1">Schweizer System empfohlen ab ca. 9 Teilnehmern.</p>
                </div>
              )}

              {form.typ === "doppel" && (
                <>
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Pool A (ein Partner kommt von hier)</label>
                    <div className="flex flex-wrap gap-2">
                      {mannschaften.map((m) => (
                        <button key={m.id} onClick={() => toggleTeam("poolA", m.id)} className="px-3 py-1.5 rounded-full text-xs font-semibold" style={form.poolA.includes(m.id) ? { background: COLORS.petrol, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}>
                          {m.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Pool B (der andere Partner kommt von hier)</label>
                    <div className="flex flex-wrap gap-2">
                      {mannschaften.map((m) => (
                        <button key={m.id} onClick={() => toggleTeam("poolB", m.id)} className="px-3 py-1.5 rounded-full text-xs font-semibold" style={form.poolB.includes(m.id) ? { background: COLORS.petrol, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}>
                          {m.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs text-gray-400 mb-1">Sätze pro Spiel</label>
                <select value={form.saetzeProSpiel} onChange={(e) => setForm({ ...form, saetzeProSpiel: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm">
                  <option value={1}>1 Gewinnsatz (schnelles Spiel)</option>
                  <option value={3}>2 Gewinnsätze</option>
                  <option value={5}>3 Gewinnsätze (Standard)</option>
                </select>
              </div>

              {form.typ === "einzel" && form.system === "schweizer_system" && (
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Anzahl Runden (optional)</label>
                  <input
                    type="number" inputMode="numeric" min={1} max={20} placeholder="offen — die Leitung beendet das Turnier selbst"
                    value={form.runden} onChange={(e) => setForm({ ...form, runden: e.target.value })}
                    className="w-full border rounded-md px-3 py-2 text-sm"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">Nach der letzten Runde endet das Turnier von selbst und die Auswertung erscheint. Üblich sind 4 bis 6 Runden; mehr als Teilnehmer minus 1 sind ohne Wiederholungen nicht möglich.</p>
                </div>
              )}

              {(form.typ === "doppel" || form.system === "rundenturnier") && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.mitRueckspiel} onChange={(e) => setForm({ ...form, mitRueckspiel: e.target.checked })} />
                  Hin- und Rückspiel (jede Paarung spielt zweimal, mit vertauschten Seiten)
                </label>
              )}

              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.mitUmfrage} onChange={(e) => setForm({ ...form, mitUmfrage: e.target.checked })} />
                Umfrage zur Anmeldung erstellen (an alle Spieler)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.mitKalender} onChange={(e) => setForm({ ...form, mitKalender: e.target.checked })} disabled={!form.datum} />
                Termin in den Kalender eintragen {!form.datum && <span className="text-xs text-gray-400">(braucht ein Datum)</span>}
              </label>

              {fehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
              <p className="text-xs text-gray-500 mb-3 flex items-start gap-1.5">
                <Mail size={13} className="mt-0.5 shrink-0" />
                <span>Zum Turnier entsteht automatisch eine Anmelde-Umfrage — die eingeladenen Spieler bekommen sie auch per E-Mail.</span>
              </p>
              <button onClick={turnierErstellen} disabled={speichernLadend} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: speichernLadend ? 0.6 : 1 }}>
                {speichernLadend ? "Lege an…" : "Turnier anlegen"}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="bg-white rounded-lg border divide-y">
        {ladend ? (
          <div className="p-5"><Leerzustand text="Lade Turniere…" /></div>
        ) : turniere.length === 0 ? (
          <div className="p-5"><Leerzustand text="Noch keine Turniere angelegt." /></div>
        ) : (
          turniere.map((t) => (
            <button key={t.id} onClick={() => setAusgewaehlteId(t.id)} className="w-full text-left p-4 hover:bg-gray-50 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-sm" style={{ color: COLORS.anthracite }}>{t.titel}</p>
                <p className="text-xs text-gray-400">
                  {t.typ === "doppel" ? "Doppel" : t.system === "schweizer_system" ? "Einzel · Schweizer System" : "Einzel · Jeder gegen Jeden"}
                  {t.datum ? ` · ${formatDatum(t.datum)}` : ""}
                </p>
              </div>
              <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full shrink-0" style={statusFarbe[t.status]}>{statusLabel[t.status]}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

function TurnierDetail({ turnierId, profil, onZurueck }) {
  const [turnier, setTurnier] = useState(null);
  const [teilnehmer, setTeilnehmer] = useState([]);
  const [alleSpieler, setAlleSpieler] = useState([]);
  const [paare, setPaare] = useState([]);
  const [spiele, setSpiele] = useState([]);
  const [umfrageJaIds, setUmfrageJaIds] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [aktionLadend, setAktionLadend] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [neuerTeilnehmerId, setNeuerTeilnehmerId] = useState("");
  const [lpzNachSpieler, setLpzNachSpieler] = useState({}); // Spieler-ID -> LPZ (für das Freilos in Runde 1)
  const [mannschaftenListe, setMannschaftenListe] = useState([]);
  const [hinweise, setHinweise] = useState([]);
  const [bearbeitenForm, setBearbeitenForm] = useState(null);
  const [loeschenOffen, setLoeschenOffen] = useState(false);
  const [mitVerknuepfungenLoeschen, setMitVerknuepfungenLoeschen] = useState(true);
  const [druckRunde, setDruckRunde] = useState(null);
  const [urkundenOffen, setUrkundenOffen] = useState(false);

  // Festgelegte Rundenzahl (optional). Ist die letzte Runde komplett gespielt — oder bei "Jeder gegen Jeden" alles gespielt —,
  // ist das Turnier zu Ende: die Leitung schließt es von selbst ab, und alle sehen sofort die Auswertung.
  const rundenGesamt = turnier?.runden_gesamt ? Number(turnier.runden_gesamt) : null;
  const letzteRundeErreicht = Boolean(rundenGesamt) && (turnier?.aktuelle_runde || 0) >= rundenGesamt;
  const turnierZuEnde = turnier?.status === "laufend" && spiele.length > 0 && spiele.every((sp) => sp.gespielt) &&
    (turnier.system === "rundenturnier" || letzteRundeErreicht);
  const beendet = turnier?.status === "abgeschlossen" || turnierZuEnde;
  const darf = darfTurniereVerwalten(profil) && !beendet;

  async function laden(still = false) {
    if (!still) setLadend(true);
    const { data: t } = await supabase.from("turniere").select("*").eq("id", turnierId).single();
    setTurnier(t);

    const [{ data: tn }, { data: sp }, { data: pa }, { data: sl }] = await Promise.all([
      supabase.from("turnier_teilnehmer").select("*").eq("turnier_id", turnierId),
      supabase.from("turnier_spiele").select("*").eq("turnier_id", turnierId).order("runde"),
      supabase.from("turnier_paare").select("*").eq("turnier_id", turnierId),
      supabase.from("profiles").select("id, vorname, nachname, mannschaft_id"),
    ]);
    setTeilnehmer(tn ?? []);
    setSpiele(sp ?? []);
    setPaare(pa ?? []);
    setAlleSpieler(sl ?? []);

    if (t?.umfrage_id) {
      const { data: antworten } = await supabase.from("umfrage_antworten").select("spieler_id, ausgewaehlte_optionen").eq("umfrage_id", t.umfrage_id);
      setUmfrageJaIds((antworten ?? []).filter((a) => a.ausgewaehlte_optionen.includes(0)).map((a) => a.spieler_id));
    } else {
      setUmfrageJaIds([]);
    }
    if (!still) await lpzLaden(sl ?? []);
    setLadend(false);
  }

  // LPZ der Vereinsspieler: aus der offiziellen Mannschaftsmeldung bzw. den aktuellen Spielerwerten der XML-Schnittstelle
  async function lpzLaden(spielerListe) {
    const { data: aktiv } = await supabase.from("saisons").select("id").eq("aktiv", true);
    const saisonIds = (aktiv ?? []).map((x) => x.id);
    const [{ data: infos }, { data: xml }, { data: teams }] = await Promise.all([
      saisonIds.length ? supabase.from("mannschaft_info").select("spieler").in("saison_id", saisonIds) : Promise.resolve({ data: [] }),
      saisonIds.length ? supabase.from("team_spieler").select("name, lpz, mannschaft").in("saison_id", saisonIds).not("lpz", "is", null) : Promise.resolve({ data: [] }),
      supabase.from("mannschaften").select("id, name, hierarchie_stufe"),
    ]);
    setMannschaftenListe(sortiereMannschaften(teams));
    const eigeneXml = (xml ?? []).filter((r) => nameNormalisieren(r.mannschaft).replace(/ /g, "").startsWith("ttv97kamenz")).map((r) => ({ name: r.name, lpz: r.lpz }));
    const meldungen = (infos ?? []).map((i) => i.spieler).filter(Array.isArray);
    const karte = {};
    for (const person of spielerListe) {
      const treffer = [eigeneXml, ...meldungen].map((liste) => offiziellePosition(person, liste)).find((x) => lpzZahl(x?.lpz));
      if (treffer) karte[person.id] = lpzZahl(treffer.lpz);
    }
    setLpzNachSpieler(karte);
  }

  useEffect(() => { laden(); }, [turnierId]);

  // Läuft das Turnier, holt die Ansicht alle 30 Sekunden still nach, was andere Spieler inzwischen eingetragen haben
  useEffect(() => {
    if (turnier?.status !== "laufend") return;
    const uhr = setInterval(() => { if (!document.hidden) laden(true); }, 30000);
    return () => clearInterval(uhr);
  }, [turnier?.status, turnierId]);

  useEffect(() => {
    if (turnierZuEnde && darfTurniereVerwalten(profil)) turnierAbschliessen();
  }, [turnierZuEnde]);

  const spielerNamen = {};
  alleSpieler.forEach((s) => { spielerNamen[s.id] = `${s.vorname} ${s.nachname}`; });

  const paarNamen = {};
  paare.forEach((p) => { paarNamen[p.id] = `${spielerNamen[p.spieler_a_id] ?? "?"} / ${spielerNamen[p.spieler_b_id] ?? "?"}`; });

  const teilnehmerIds = teilnehmer.map((t) => t.spieler_id);
  const nochNichtUebernommen = umfrageJaIds.filter((id) => !teilnehmerIds.includes(id));
  const nichtTeilnehmer = alleSpieler.filter((s) => !teilnehmerIds.includes(s.id));

  // Die Teilnehmer lassen sich nur ändern, solange das Turnier noch nicht gestartet ist
  const teilnehmerAenderbar = darfTurniereVerwalten(profil) && turnier?.status === "anmeldung_offen" && spiele.length === 0 && paare.length === 0;

  async function teilnehmerAusUmfrageUebernehmen() {
    if (nochNichtUebernommen.length === 0 || !teilnehmerAenderbar) return;
    setFehler(null);
    setAktionLadend(true);
    const { error } = await supabase.from("turnier_teilnehmer").insert(nochNichtUebernommen.map((spieler_id) => ({ turnier_id: turnierId, spieler_id })));
    setAktionLadend(false);
    if (error) setFehler(`Die Teilnehmer konnten nicht übernommen werden: ${error.message}`);
    laden(true);
  }

  async function teilnehmerHinzufuegen() {
    if (!neuerTeilnehmerId || !teilnehmerAenderbar) return;
    setFehler(null);
    const { error } = await supabase.from("turnier_teilnehmer").insert({ turnier_id: turnierId, spieler_id: neuerTeilnehmerId });
    if (error) setFehler(`Der Teilnehmer konnte nicht hinzugefügt werden: ${error.message}`);
    setNeuerTeilnehmerId("");
    laden(true);
  }

  async function alleSpielerHinzufuegen() {
    if (nichtTeilnehmer.length === 0 || !teilnehmerAenderbar) return;
    setFehler(null);
    setAktionLadend(true);
    const { error } = await supabase.from("turnier_teilnehmer").insert(nichtTeilnehmer.map((s) => ({ turnier_id: turnierId, spieler_id: s.id })));
    setAktionLadend(false);
    if (error) setFehler(`Die Spieler konnten nicht hinzugefügt werden: ${error.message}`);
    laden(true);
  }

  async function teilnehmerEntfernen(id) {
    if (!teilnehmerAenderbar) return;
    setFehler(null);
    const { data, error } = await supabase.from("turnier_teilnehmer").delete().eq("id", id).select("id");
    if (error || !data?.length) setFehler(`Der Teilnehmer konnte nicht entfernt werden. ${error?.message ?? "Dafür fehlt die Berechtigung — bitte turniere-und-bilder.sql ausführen."}`);
    laden(true);
  }

  // Turnier ändern (nur vor dem Start)
  function bearbeitenOeffnen() {
    setFehler(null);
    setBearbeitenForm({
      titel: turnier.titel ?? "", beschreibung: turnier.beschreibung ?? "", datum: turnier.datum ?? "",
      saetzeProSpiel: turnier.saetze_pro_spiel, runden: turnier.runden_gesamt ?? "", system: turnier.system, mitRueckspiel: Boolean(turnier.mit_rueckspiel),
      poolA: turnier.doppel_pool_a ?? [], poolB: turnier.doppel_pool_b ?? [],
    });
  }

  function poolUmschalten(feld, mannschaftId) {
    setBearbeitenForm((f) => ({ ...f, [feld]: f[feld].includes(mannschaftId) ? f[feld].filter((id) => id !== mannschaftId) : [...f[feld], mannschaftId] }));
  }

  async function aenderungenSpeichern() {
    const f = bearbeitenForm;
    setFehler(null);
    if (!f.titel.trim()) return setFehler("Bitte einen Titel eingeben.");
    const doppel = turnier.typ === "doppel";
    if (doppel && turnier.status === "anmeldung_offen" && spiele.length === 0 && (f.poolA.length === 0 || f.poolB.length === 0)) return setFehler("Bitte für beide Pools mindestens eine Mannschaft auswählen.");
    const gestartet = turnier.status !== "anmeldung_offen" || spiele.length > 0;
    const werte = {
      titel: f.titel.trim(),
      beschreibung: f.beschreibung.trim() || null,
      datum: f.datum || null,
    };
    // Art, System und Sätze lassen sich nur ändern, solange noch nichts ausgelost ist
    if (!gestartet) {
      werte.saetze_pro_spiel = Number(f.saetzeProSpiel);
      werte.mit_rueckspiel = doppel || f.system === "rundenturnier" ? f.mitRueckspiel : false;
      if (!doppel) werte.system = f.system;
      if (doppel) { werte.doppel_pool_a = f.poolA; werte.doppel_pool_b = f.poolB; }
    }
    // Rundenzahl: auch nach dem Start änderbar, aber nicht unter die schon ausgeloste Runde
    const systemJetzt = gestartet ? turnier.system : f.system;
    if (!doppel && systemJetzt === "schweizer_system") {
      const neu = f.runden === "" || f.runden == null ? null : Math.floor(Number(f.runden));
      if (neu !== null && !(neu >= 1)) return setFehler("Die Rundenzahl muss mindestens 1 sein — oder das Feld leer lassen.");
      if (neu !== null && neu < (turnier.aktuelle_runde || 0)) return setFehler(`Es ist schon Runde ${turnier.aktuelle_runde} ausgelost — weniger Runden sind nicht mehr möglich.`);
      if (neu !== (turnier.runden_gesamt ?? null)) werte.runden_gesamt = neu;
    }
    setAktionLadend(true);
    const { data, error } = await supabase.from("turniere").update(werte).eq("id", turnierId).select("id");
    if (error || !data?.length) {
      setAktionLadend(false);
      return setFehler(`Die Änderungen konnten nicht gespeichert werden. ${error?.message ?? "Dafür fehlt die Berechtigung — bitte turniere-und-bilder.sql ausführen."}${/runden_gesamt/.test(error?.message ?? "") ? " Bitte zuerst turnier-runden.sql ausführen." : ""}`);
    }
    // Umfrage und Kalendertermin ziehen mit (nicht kritisch: schlägt das fehl, bleibt das Turnier trotzdem geändert)
    if (turnier.umfrage_id) {
      await supabase.from("umfragen").update({ titel: `Anmeldung: ${werte.titel}`, beschreibung: f.datum ? `Termin: ${formatDatum(f.datum)}` : null }).eq("id", turnier.umfrage_id);
    }
    if (turnier.kalender_ereignis_id) {
      const termin = { titel: werte.titel };
      if (f.datum) {
        const start = new Date(`${f.datum}T09:00`);
        termin.datum = start.toISOString();
        termin.datum_ende = new Date(start.getTime() + 4 * 60 * 60000).toISOString();
      }
      await supabase.from("kalender_ereignisse").update(termin).eq("id", turnier.kalender_ereignis_id);
    }
    setAktionLadend(false);
    setBearbeitenForm(null);
    laden(true);
  }

  // Turnier löschen. Zuerst das Turnier selbst; hängen Spiele daran, werden sie vorher entfernt.
  async function turnierLoeschen() {
    setFehler(null);
    setAktionLadend(true);
    const loeschen = () => supabase.from("turniere").delete().eq("id", turnierId).select("id");
    let { data, error } = await loeschen();
    if (error && error.code === "23503") {
      for (const name of ["turnier_spiele", "turnier_paare", "turnier_teilnehmer"]) {
        const r = await supabase.from(name).delete().eq("turnier_id", turnierId);
        if (r.error) { setAktionLadend(false); return setFehler(`Das Turnier konnte nicht gelöscht werden: ${r.error.message}`); }
      }
      ({ data, error } = await loeschen());
    }
    if (error || !data?.length) {
      setAktionLadend(false);
      return setFehler(`Das Turnier konnte nicht gelöscht werden. ${error?.message ?? "Dafür fehlt die Berechtigung — bitte turniere-und-bilder.sql ausführen."}`);
    }
    if (mitVerknuepfungenLoeschen) {
      if (turnier.umfrage_id) await supabase.from("umfragen").delete().eq("id", turnier.umfrage_id);
      if (turnier.kalender_ereignis_id) await supabase.from("kalender_ereignisse").delete().eq("id", turnier.kalender_ereignis_id);
    }
    setAktionLadend(false);
    onZurueck();
  }

  function mischen(liste) {
    const kopie = [...liste];
    for (let i = kopie.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [kopie[i], kopie[j]] = [kopie[j], kopie[i]];
    }
    return kopie;
  }

  async function paareAuslosen() {
    setFehler(null);
    const poolA = mischen(alleSpieler.filter((s) => teilnehmerIds.includes(s.id) && (turnier.doppel_pool_a ?? []).includes(s.mannschaft_id)));
    const poolB = mischen(alleSpieler.filter((s) => teilnehmerIds.includes(s.id) && (turnier.doppel_pool_b ?? []).includes(s.mannschaft_id)));
    const anzahl = Math.min(poolA.length, poolB.length);
    if (anzahl < 2) return setFehler("Zu wenige Teilnehmer in Pool A oder Pool B für eine Auslosung.");

    setAktionLadend(true);
    const neuePaare = [];
    for (let i = 0; i < anzahl; i++) {
      neuePaare.push({ turnier_id: turnierId, spieler_a_id: poolA[i].id, spieler_b_id: poolB[i].id });
    }
    const { data: eingefuegtePaare } = await supabase.from("turnier_paare").insert(neuePaare).select();

    const spieleNeu = [];
    for (let i = 0; i < eingefuegtePaare.length; i++) {
      for (let j = i + 1; j < eingefuegtePaare.length; j++) {
        spieleNeu.push({ turnier_id: turnierId, runde: 1, paar_a_id: eingefuegtePaare[i].id, paar_b_id: eingefuegtePaare[j].id });
        if (turnier.mit_rueckspiel) {
          spieleNeu.push({ turnier_id: turnierId, runde: 2, paar_a_id: eingefuegtePaare[j].id, paar_b_id: eingefuegtePaare[i].id });
        }
      }
    }
    if (spieleNeu.length > 0) await supabase.from("turnier_spiele").insert(spieleNeu);

    await supabase.from("turniere").update({ status: "laufend", aktuelle_runde: turnier.mit_rueckspiel ? 2 : 1 }).eq("id", turnierId);
    setAktionLadend(false);
    laden();
  }

  async function alleRundenturnierPaarungenErstellen() {
    const teilnehmerListe = teilnehmerIds.map((id) => ({ id }));
    const spieleNeu = [];
    for (let i = 0; i < teilnehmerListe.length; i++) {
      for (let j = i + 1; j < teilnehmerListe.length; j++) {
        spieleNeu.push({ turnier_id: turnierId, runde: 1, spieler_a_id: teilnehmerListe[i].id, spieler_b_id: teilnehmerListe[j].id });
        if (turnier.mit_rueckspiel) {
          spieleNeu.push({ turnier_id: turnierId, runde: 2, spieler_a_id: teilnehmerListe[j].id, spieler_b_id: teilnehmerListe[i].id });
        }
      }
    }
    if (spieleNeu.length === 0) return;
    setAktionLadend(true);
    await supabase.from("turnier_spiele").insert(spieleNeu);
    await supabase.from("turniere").update({ status: "laufend", aktuelle_runde: turnier.mit_rueckspiel ? 2 : 1 }).eq("id", turnierId);
    setAktionLadend(false);
    laden();
  }

  async function naechsteRundeAuslosen() {
    setFehler(null);
    setHinweise([]);
    const stats = berechneEinzelTabelle(teilnehmerIds, spiele, spielerNamen);
    const bereitsGespielt = new Set();
    spiele.filter((s) => !s.ist_freilos).forEach((s) => bereitsGespielt.add([s.spieler_a_id, s.spieler_b_id].sort().join("|")));
    const bereitsFreilos = new Set(spiele.filter((s) => s.ist_freilos).map((s) => s.spieler_a_id ?? s.spieler_b_id));

    const erstesRunde = spiele.length === 0;
    const { paarungen, freilos, hinweise: meldungen, fehler: auslosungFehler } =
      schweizerPaarung(stats, bereitsGespielt, bereitsFreilos, erstesRunde, (id) => lpzNachSpieler[id] ?? 0);
    if (auslosungFehler) return setFehler(auslosungFehler);
    const naechsteRunde = (turnier.aktuelle_runde || 0) + 1;

    setAktionLadend(true);
    // Alle Zeilen müssen dieselben Felder tragen: Beim Einfügen mehrerer Zeilen setzt die Schnittstelle fehlende Felder
    // sonst ausdrücklich auf "leer" und umgeht damit die Standardwerte der Datenbank (saetze_a/saetze_b dürfen nicht leer sein).
    const spieleNeu = paarungen.map(([a, b]) => ({
      turnier_id: turnierId, runde: naechsteRunde, spieler_a_id: a.id, spieler_b_id: b.id,
      ist_freilos: false, gespielt: false, gespielt_am: null, saetze_a: 0, saetze_b: 0,
    }));
    if (freilos) {
      // Freilos: ein Spielgewinn, aber ohne Sätze und Punkte
      spieleNeu.push({
        turnier_id: turnierId, runde: naechsteRunde, spieler_a_id: freilos.id, spieler_b_id: null, ist_freilos: true,
        gespielt: true, gespielt_am: new Date().toISOString(), saetze_a: 0, saetze_b: 0,
      });
    }
    const { error } = await supabase.from("turnier_spiele").insert(spieleNeu);
    if (error) {
      setAktionLadend(false);
      return setFehler(`Die Runde konnte nicht ausgelost werden: ${error.message}`);
    }
    await supabase.from("turniere").update({ status: "laufend", aktuelle_runde: naechsteRunde }).eq("id", turnierId);
    setAktionLadend(false);
    setHinweise(meldungen ?? []);
    laden(true);
  }

  async function turnierAbschliessen() {
    await supabase.from("turniere").update({ status: "abgeschlossen" }).eq("id", turnierId);
    laden(true);
  }

  async function ergebnisSpeichern(spielId, saetzeArray) {
    setFehler(null);
    const { saetze_a, saetze_b } = berechneMatchAusSaetzen(saetzeArray);
    const { data, error } = await supabase
      .from("turnier_spiele")
      .update({ saetze: saetzeArray, saetze_a, saetze_b, gespielt: true, gespielt_am: new Date().toISOString() })
      .eq("id", spielId)
      .select("id");
    if (error || !data?.length) {
      setFehler(`Das Ergebnis konnte nicht gespeichert werden. ${error?.message ?? "Dafür fehlt die Berechtigung — bitte turniere-und-bilder.sql ausführen."}`);
    }
    laden(true);
  }

  if (ladend || !turnier) return <Leerzustand text="Lade Turnier…" />;

  const istDoppel = turnier.typ === "doppel";
  const rundenNummern = [...new Set(spiele.map((s) => s.runde))].sort((a, b) => a - b);
  const aktuelleRundeSpiele = spiele.filter((s) => s.runde === turnier.aktuelle_runde);
  const aktuelleRundeFertig = aktuelleRundeSpiele.length > 0 && aktuelleRundeSpiele.every((s) => s.gespielt);
  const kannNaechsteRundeAuslosen = darf && !istDoppel && turnier.system === "schweizer_system" && (turnier.aktuelle_runde === 0 || aktuelleRundeFertig) && !letzteRundeErreicht && teilnehmer.length >= 2;

  const tabelle = istDoppel ? berechneDoppelTabelle(paare.map((p) => ({ id: p.id, name: paarNamen[p.id] })), spiele) : berechneEinzelTabelle(teilnehmerIds, spiele, spielerNamen);

  // Jeder Spieler trägt das Ergebnis seiner eigenen Partie selbst ein. Im Schweizer System nur in der laufenden Runde,
  // damit eine bereits abgeschlossene Runde nicht nachträglich verändert wird.
  const meinePaarIds = paare.filter((p) => p.spieler_a_id === profil.id || p.spieler_b_id === profil.id).map((p) => p.id);
  const meinSpiel = (sp) => !sp.ist_freilos && (istDoppel
    ? meinePaarIds.includes(sp.paar_a_id) || meinePaarIds.includes(sp.paar_b_id)
    : sp.spieler_a_id === profil.id || sp.spieler_b_id === profil.id);
  const spielerDarfEintragen = (sp) =>
    turnier.status === "laufend" && meinSpiel(sp) && (turnier.system !== "schweizer_system" || sp.runde === turnier.aktuelle_runde);
  const meineOffenenSpiele = spiele.filter((sp) => !sp.gespielt && spielerDarfEintragen(sp)).slice(0, 3);
  const imBlock = new Set(meineOffenenSpiele.map((sp) => sp.id));
  const kannEintragen = (sp) => !imBlock.has(sp.id) && (darf || spielerDarfEintragen(sp));
  const spielNamen = (sp) => ({
    nameA: istDoppel ? paarNamen[sp.paar_a_id] : spielerNamen[sp.spieler_a_id],
    nameB: sp.ist_freilos ? "Freilos" : istDoppel ? paarNamen[sp.paar_b_id] : spielerNamen[sp.spieler_b_id],
  });
  const gestartet = turnier.status !== "anmeldung_offen" || spiele.length > 0;
  const rundenBezeichnung = (runde) =>
    turnier.mit_rueckspiel && (istDoppel || turnier.system === "rundenturnier")
      ? (runde === 1 ? "Hinspiel" : runde === 2 ? "Rückspiel" : `Runde ${runde}`)
      : istDoppel ? "Spiele" : `Runde ${runde}`;

  return (
    <div className="space-y-4 max-w-5xl">
      <button onClick={onZurueck} className="text-xs flex items-center gap-1" style={{ color: COLORS.petrol }}>
        <ArrowLeft size={14} /> Zurück zu allen Turnieren
      </button>

      <div className="bg-white rounded-lg border p-5">
        <h2 className="font-bold text-lg" style={{ color: COLORS.anthracite, fontFamily: "Oswald, sans-serif" }}>{turnier.titel}</h2>
        {turnier.beschreibung && <p className="text-sm text-gray-500 mt-1">{turnier.beschreibung}</p>}
        <p className="text-xs text-gray-400 mt-2">
          {istDoppel ? "Doppel" : turnier.system === "schweizer_system" ? "Einzel · Schweizer System" : "Einzel · Jeder gegen Jeden"}
          {turnier.datum ? ` · ${formatDatum(turnier.datum)}` : ""} · {mehrheitSaetze(turnier.saetze_pro_spiel)} Gewinnsätze
          {turnier.mit_rueckspiel ? " · Hin- und Rückspiel" : ""}
          {rundenGesamt && !istDoppel ? ` · ${rundenGesamt} Runden${(turnier.aktuelle_runde || 0) > 0 && !beendet ? ` (jetzt Runde ${turnier.aktuelle_runde})` : ""}` : ""}
        </p>
        {darfTurniereVerwalten(profil) && (
          <div className="flex flex-wrap items-center gap-4 mt-3">
            {turnier.status === "laufend" && (
              <button onClick={turnierAbschliessen} className="text-xs underline" style={{ color: COLORS.orangeDeep }}>Turnier abschließen</button>
            )}
            <button onClick={() => setDruckRunde("leer")} className="text-xs flex items-center gap-1" style={{ color: COLORS.petrol }}>
              <Printer size={12} /> Spielzettel-Vordruck (leer)
            </button>
            {!bearbeitenForm && (
              <button onClick={bearbeitenOeffnen} className="text-xs flex items-center gap-1" style={{ color: COLORS.petrol }}>
                <Pencil size={12} /> Turnier bearbeiten
              </button>
            )}
            {!loeschenOffen && (
              <button onClick={() => setLoeschenOffen(true)} className="text-xs flex items-center gap-1" style={{ color: COLORS.orangeDeep }}>
                <Trash2 size={12} /> Turnier löschen
              </button>
            )}
          </div>
        )}

        {loeschenOffen && (
          <div className="mt-3 p-3 rounded-md border" style={{ background: "#FBE9DA" }}>
            <p className="text-sm font-semibold" style={{ color: COLORS.anthracite }}>Turnier „{turnier.titel}“ wirklich löschen?</p>
            <p className="text-xs text-gray-600 mt-1">Alle Teilnehmer, Spiele und Ergebnisse gehen verloren. Das lässt sich nicht rückgängig machen.</p>
            {(turnier.umfrage_id || turnier.kalender_ereignis_id) && (
              <label className="flex items-center gap-2 text-xs mt-2">
                <input type="checkbox" checked={mitVerknuepfungenLoeschen} onChange={(e) => setMitVerknuepfungenLoeschen(e.target.checked)} />
                Anmelde-Umfrage und Kalendertermin ebenfalls löschen
              </label>
            )}
            <div className="flex gap-2 mt-3">
              <button onClick={turnierLoeschen} disabled={aktionLadend} className="px-3 py-1.5 rounded-md text-white text-xs font-semibold" style={{ background: COLORS.orangeDeep, opacity: aktionLadend ? 0.6 : 1 }}>
                {aktionLadend ? "Lösche…" : "Endgültig löschen"}
              </button>
              <button onClick={() => setLoeschenOffen(false)} className="px-3 py-1.5 rounded-md text-xs border bg-white">Abbrechen</button>
            </div>
          </div>
        )}

        {bearbeitenForm && (
          <div className="mt-4 space-y-3 border-t pt-4">
            <input placeholder="Titel" value={bearbeitenForm.titel} onChange={(e) => setBearbeitenForm({ ...bearbeitenForm, titel: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
            <textarea placeholder="Beschreibung (optional)" value={bearbeitenForm.beschreibung} onChange={(e) => setBearbeitenForm({ ...bearbeitenForm, beschreibung: e.target.value })} rows={2} className="w-full border rounded-md px-3 py-2 text-sm" />
            <div>
              <label className="block text-xs text-gray-400 mb-1">Datum (optional)</label>
              <input type="date" style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", WebkitAppearance: "none", appearance: "none" }} value={bearbeitenForm.datum} onChange={(e) => setBearbeitenForm({ ...bearbeitenForm, datum: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm" />
            </div>
            {!istDoppel && (gestartet ? turnier.system : bearbeitenForm.system) === "schweizer_system" && (
              <div>
                <label className="block text-xs text-gray-400 mb-1">Anzahl Runden (optional, leer = die Leitung beendet das Turnier selbst)</label>
                <input
                  type="number" inputMode="numeric" min={1} max={20}
                  value={bearbeitenForm.runden ?? ""} onChange={(e) => setBearbeitenForm({ ...bearbeitenForm, runden: e.target.value })}
                  className="w-full border rounded-md px-3 py-2 text-sm"
                />
              </div>
            )}
            {!gestartet ? (
              <>
                {!istDoppel && (
                  <div className="flex gap-2">
                    {[["schweizer_system", "Schweizer System"], ["rundenturnier", "Jeder gegen Jeden"]].map(([wert, text]) => (
                      <button key={wert} onClick={() => setBearbeitenForm({ ...bearbeitenForm, system: wert })} className="flex-1 px-3 py-2 rounded-md text-sm font-semibold" style={bearbeitenForm.system === wert ? { background: COLORS.orange, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}>
                        {text}
                      </button>
                    ))}
                  </div>
                )}
                {istDoppel && ["poolA", "poolB"].map((feld) => (
                  <div key={feld}>
                    <label className="block text-xs text-gray-400 mb-1">{feld === "poolA" ? "Pool A" : "Pool B"}</label>
                    <div className="flex flex-wrap gap-2">
                      {mannschaftenListe.map((m) => (
                        <button key={m.id} onClick={() => poolUmschalten(feld, m.id)} className="px-3 py-1.5 rounded-full text-xs font-semibold" style={bearbeitenForm[feld].includes(m.id) ? { background: COLORS.petrol, color: "white" } : { background: "#fff", border: "1px solid #ddd" }}>
                          {m.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <select value={bearbeitenForm.saetzeProSpiel} onChange={(e) => setBearbeitenForm({ ...bearbeitenForm, saetzeProSpiel: e.target.value })} className="w-full border rounded-md px-3 py-2 text-sm">
                  <option value={1}>1 Gewinnsatz (schnelles Spiel)</option>
                  <option value={3}>2 Gewinnsätze</option>
                  <option value={5}>3 Gewinnsätze (Standard)</option>
                </select>
                {(istDoppel || bearbeitenForm.system === "rundenturnier") && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={bearbeitenForm.mitRueckspiel} onChange={(e) => setBearbeitenForm({ ...bearbeitenForm, mitRueckspiel: e.target.checked })} />
                    Hin- und Rückspiel
                  </label>
                )}
              </>
            ) : (
              <p className="text-xs text-gray-400">Das Turnier ist bereits gestartet — System, Sätze und Teilnehmer lassen sich jetzt nicht mehr ändern. Titel, Beschreibung und Datum schon.</p>
            )}
            <div className="flex gap-2">
              <button onClick={aenderungenSpeichern} disabled={aktionLadend} className="px-4 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: aktionLadend ? 0.6 : 1 }}>
                {aktionLadend ? "Speichere…" : "Änderungen speichern"}
              </button>
              <button onClick={() => setBearbeitenForm(null)} className="px-4 py-2 rounded-md text-sm border">Abbrechen</button>
            </div>
          </div>
        )}
      </div>

      {meineOffenenSpiele.length > 0 && (
        <div className="bg-white rounded-lg border-2 p-5" style={{ borderColor: COLORS.petrol }}>
          <SectionLabel icon={Trophy}>{meineOffenenSpiele.length === 1 ? "Dein Spiel" : "Deine Spiele"}</SectionLabel>
          <p className="text-xs text-gray-500 mb-1">Trag hier die Sätze ein, sobald ihr fertig seid. Das Ergebnis wird dem Spiel direkt zugeordnet und ist für alle sichtbar.</p>
          <div className="divide-y">
            {meineOffenenSpiele.map((sp) => (
              <SpielZeile
                key={sp.id}
                spiel={sp}
                {...spielNamen(sp)}
                saetzeProSpiel={turnier.saetze_pro_spiel}
                darf={true}
                onSpeichern={(saetze) => ergebnisSpeichern(sp.id, saetze)}
              />
            ))}
          </div>
        </div>
      )}

      {turnier.umfrage_id && (
        <div className="bg-white rounded-lg border p-5">
          <SectionLabel icon={Vote}>Anmeldung</SectionLabel>
          <p className="text-sm text-gray-500">{umfrageJaIds.length} Zusagen über die Anmelde-Umfrage.</p>
          {teilnehmerAenderbar && nochNichtUebernommen.length > 0 && (
            <button onClick={teilnehmerAusUmfrageUebernehmen} disabled={aktionLadend} className="mt-2 px-3 py-1.5 rounded-md text-white text-xs font-semibold" style={{ background: COLORS.orange }}>
              {nochNichtUebernommen.length} neue Zusage(n) übernehmen
            </button>
          )}
        </div>
      )}

      <div className="bg-white rounded-lg border p-5">
        <SectionLabel icon={Users}>Teilnehmer ({teilnehmer.length})</SectionLabel>
        <div className="flex flex-wrap gap-2 mb-3">
          {teilnehmer.map((t) => (
            <span key={t.id} className="text-xs px-2 py-1 rounded-full flex items-center gap-1" style={{ background: "#F1F1EF" }}>
              {spielerNamen[t.spieler_id] ?? "?"}
              {lpzNachSpieler[t.spieler_id] && <span className="text-[10px] text-gray-400">LPZ {lpzNachSpieler[t.spieler_id]}</span>}
              {teilnehmerAenderbar && (
                <button onClick={() => teilnehmerEntfernen(t.id)} className="text-gray-400 hover:text-gray-600"><X size={12} /></button>
              )}
            </span>
          ))}
          {teilnehmer.length === 0 && <p className="text-sm text-gray-400">Noch keine Teilnehmer.</p>}
        </div>
        {darfTurniereVerwalten(profil) && gestartet && (
          <p className="text-xs text-gray-400">Das Turnier ist gestartet — die Teilnehmer lassen sich nicht mehr ändern.</p>
        )}
        {teilnehmerAenderbar && nichtTeilnehmer.length > 0 && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <select value={neuerTeilnehmerId} onChange={(e) => setNeuerTeilnehmerId(e.target.value)} className="flex-1 border rounded-md px-3 py-2 text-sm">
                <option value="">Spieler manuell hinzufügen…</option>
                {nichtTeilnehmer.map((s) => <option key={s.id} value={s.id}>{s.vorname} {s.nachname}</option>)}
              </select>
              <button onClick={teilnehmerHinzufuegen} className="px-3 py-2 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.petrol }}>+</button>
            </div>
            <button onClick={alleSpielerHinzufuegen} className="text-xs underline" style={{ color: COLORS.petrol }}>
              Alle {nichtTeilnehmer.length} verbleibenden Vereinsspieler auf einmal hinzufügen
            </button>
          </div>
        )}
      </div>

      {fehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}

      {istDoppel && paare.length === 0 && darf && (
        <button onClick={paareAuslosen} disabled={aktionLadend} className="w-full px-4 py-3 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: aktionLadend ? 0.6 : 1 }}>
          {aktionLadend ? "Lose…" : "Paare auslosen"}
        </button>
      )}

      {!istDoppel && turnier.system === "rundenturnier" && spiele.length === 0 && darf && (
        <button onClick={alleRundenturnierPaarungenErstellen} disabled={aktionLadend} className="w-full px-4 py-3 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: aktionLadend ? 0.6 : 1 }}>
          {aktionLadend ? "Erstelle…" : "Alle Paarungen erstellen"}
        </button>
      )}

      {kannNaechsteRundeAuslosen && teilnehmer.length % 2 === 1 && (
        <p className="text-xs text-gray-500">
          Ungerade Teilnehmerzahl: {spiele.length === 0
            ? "Das Freilos in Runde 1 bekommt der Spieler mit der niedrigsten LPZ (wer keine LPZ hat, zählt als niedrigster)."
            : "Das Freilos bekommt der Letzte der Tabelle, der noch keins hatte."}
          {" "}Es zählt als Spielgewinn ohne Sätze und Punkte, und niemand bekommt es zweimal.
        </p>
      )}
      {hinweise.map((h, i) => <p key={i} className="text-xs" style={{ color: COLORS.orangeDeep }}>{h}</p>)}
      {rundenGesamt && !istDoppel && turnier.system === "schweizer_system" && turnier.status === "laufend" && letzteRundeErreicht && !beendet && (
        <p className="text-xs text-gray-500">Das ist die letzte Runde ({rundenGesamt} von {rundenGesamt}). Sobald alle Ergebnisse eingetragen sind, endet das Turnier und die Auswertung erscheint.</p>
      )}
      {rundenGesamt && !istDoppel && turnier.system === "schweizer_system" && turnier.status === "anmeldung_offen" && teilnehmer.length > 1 && rundenGesamt > teilnehmer.length - 1 && (
        <p className="text-xs" style={{ color: COLORS.orangeDeep }}>Bei {teilnehmer.length} Teilnehmern sind höchstens {teilnehmer.length - 1} Runden ohne Wiederholung möglich — du hast {rundenGesamt} eingestellt.</p>
      )}

      {kannNaechsteRundeAuslosen && (
        <button onClick={naechsteRundeAuslosen} disabled={aktionLadend} className="w-full px-4 py-3 rounded-md text-white text-sm font-semibold" style={{ background: COLORS.orange, opacity: aktionLadend ? 0.6 : 1 }}>
          {aktionLadend ? "Lose…" : `Runde ${(turnier.aktuelle_runde || 0) + 1}${rundenGesamt ? ` von ${rundenGesamt}` : ""} auslosen`}
        </button>
      )}

      {istDoppel && paare.length > 0 && (
        <div className="bg-white rounded-lg border p-5">
          <SectionLabel icon={Users}>Ausgeloste Paare</SectionLabel>
          <div className="space-y-1">
            {paare.map((p) => <p key={p.id} className="text-sm">{paarNamen[p.id]}</p>)}
          </div>
        </div>
      )}

      <div className="md:grid md:grid-cols-2 md:gap-4 md:items-start space-y-4 md:space-y-0">
        {spiele.length > 0 && (
          <div className="space-y-4">
            {rundenNummern.map((runde) => (
              <div key={runde} className="bg-white rounded-lg border p-5">
                <div className="flex items-start justify-between gap-2">
                  <SectionLabel icon={ShieldCheck}>{rundenBezeichnung(runde)}</SectionLabel>
                  {darfTurniereVerwalten(profil) && spiele.some((s) => s.runde === runde && !s.ist_freilos) && (
                    <button onClick={() => setDruckRunde(runde)} className="text-xs flex items-center gap-1 shrink-0" style={{ color: COLORS.petrol }}>
                      <Printer size={13} /> Spielzettel mit Namen
                    </button>
                  )}
                </div>
                <div className="divide-y">
                  {spiele.filter((s) => s.runde === runde).map((s) => (
                    <SpielZeile
                      key={s.id}
                      spiel={s}
                      {...spielNamen(s)}
                      saetzeProSpiel={turnier.saetze_pro_spiel}
                      darf={kannEintragen(s)}
                      onSpeichern={(saetze) => ergebnisSpeichern(s.id, saetze)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {beendet && tabelle.length > 0 && (
          <div className="rounded-lg border-2 p-5 mb-4" style={{ borderColor: COLORS.orange, background: "#FFF8F1" }}>
            <SectionLabel icon={Trophy}>Auswertung — Endstand</SectionLabel>
            <div className="space-y-2">
              {tabelle.slice(0, 3).map((r, i) => (
                <div key={r.id} className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0" style={{ background: i === 0 ? COLORS.orange : i === 1 ? "#8A9A97" : "#B07A4A" }}>{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate" style={{ color: COLORS.anthracite }}>{r.name}</p>
                    <p className="text-[11px] text-gray-500">{r.siege} Siege · {r.niederlagen} Niederlagen · Buchholz {r.buchholz ?? 0} · Sätze {r.saetzeFuer}:{r.saetzeGegen} · Punkte {r.ballFuer}:{r.ballGegen}</p>
                  </div>
                </div>
              ))}
            </div>
            {tabelle.slice(0, 3).some((r, i) => i > 0 && vergleichRang(tabelle[i - 1], r) === 0) && (
              <p className="text-xs mt-3" style={{ color: COLORS.orangeDeep }}>Mindestens zwei Plätze sind in Siegen, Buchholz, Sätzen und Punkten exakt gleich — hier entscheidet ein Stechen.</p>
            )}
            {darfTurniereVerwalten(profil) && (
              <button onClick={() => setUrkundenOffen(true)} className="mt-3 px-4 py-2 rounded-md text-white text-sm font-semibold flex items-center gap-2" style={{ background: COLORS.petrol }}>
                <Printer size={15} /> Urkunden drucken
              </button>
            )}
            <p className="text-[11px] text-gray-400 mt-3">Gewertet wird nach Siegen, bei Gleichstand nach der Buchholz-Zahl (Summe der Siege aller Gegner), dann nach Satzdifferenz und zuletzt nach der Punktdifferenz. Die vollständige Tabelle steht darunter.</p>
          </div>
        )}

        {tabelle.length > 0 && tabelle.some((r) => r.siege > 0 || r.niederlagen > 0) && (
          <div className="bg-white rounded-lg border p-5 overflow-x-auto md:sticky md:top-4">
            <SectionLabel icon={Trophy}>Tabelle {!beendet && <span className="text-xs font-normal text-gray-400">(live)</span>}</SectionLabel>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-400 border-b">
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 pr-2">Name</th>
                  <th className="py-2 px-2 text-center">Siege</th>
                  <th className="py-2 px-2 text-center" title="Buchholz-Zahl: Summe der Siege aller bisherigen Gegner">Buchholz</th>
                  <th className="py-2 px-2 text-center">Sätze</th>
                  <th className="py-2 px-2 text-center">Punkte</th>
                </tr>
              </thead>
              <tbody>
                {tabelle.map((r, i) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="py-2 pr-2 text-gray-400">{i + 1}</td>
                    <td className="py-2 pr-2 font-medium">{r.name}</td>
                    <td className="py-2 px-2 text-center">{r.siege}-{r.niederlagen}</td>
                    <td className="py-2 px-2 text-center">{r.buchholz ?? 0}</td>
                    <td className="py-2 px-2 text-center">{r.saetzeFuer}:{r.saetzeGegen}</td>
                    <td className="py-2 px-2 text-center">{r.ballFuer}:{r.ballGegen}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {urkundenOffen && <UrkundenDruck titel={turnier.titel} datum={turnier.datum} tabelle={tabelle} onSchliessen={() => setUrkundenOffen(false)} />}

      {druckRunde !== null && (
        <SpielzettelDruck
          titel={turnier.titel}
          rundenName={druckRunde === "leer" ? "" : rundenBezeichnung(druckRunde)}
          saetzeProSpiel={turnier.saetze_pro_spiel}
          spiele={druckRunde === "leer" ? null : spiele.filter((sp) => sp.runde === druckRunde && !sp.ist_freilos).map((sp) => ({ id: sp.id, ...spielNamen(sp) }))}
          onSchliessen={() => setDruckRunde(null)}
        />
      )}
    </div>
  );
}

// Vereinslogo für die Urkunden (klein eingebettet, damit die App weiter aus einer einzigen Datei besteht)
const URKUNDE_LOGO = "data:image/png;base64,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";

/* Urkunden zum Turnierende: eine A4-Seite pro Person, Plätze nach der Endtabelle, in den Farben des Vereinslogos
   (dunkles Petrol, Orange). Namen, Datum und Ort lassen sich vor dem Drucken noch ändern; die Unterschriften kommen
   von Hand auf die Linien. Rundherum bleibt ein weißer Rand, damit der Drucker nichts abschneidet. */
function UrkundenDruck({ titel, datum, tabelle, onSchliessen }) {
  const [umfang, setUmfang] = useState("3");
  const [ortDatum, setOrtDatum] = useState(`Kamenz, ${datum ? formatDatum(datum) : new Date().toLocaleDateString("de-DE")}`);
  const [links, setLinks] = useState("Turnierleitung");
  const [rechts, setRechts] = useState("Vorstand");
  const eintraege = tabelle
    .map((r, i) => ({ platz: i + 1, name: r.name }))
    .filter((e) => (umfang === "alle" ? true : e.platz <= Number(umfang)));

  const css = `
    .urkunde-portal { position: fixed; inset: 0; z-index: 9999; background: #e9e7e1; overflow: auto; color: #022320; font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .urkunde-steuerung { position: sticky; top: 0; z-index: 2; background: #F4F3EF; padding: 10px 14px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; border-bottom: 1px solid #ddd; font-size: 13px; color: #222; }
    .urkunde-steuerung input, .urkunde-steuerung select { border: 1px solid #ccc; border-radius: 6px; padding: 5px 6px; background: #fff; }
    .urkunde { box-sizing: border-box; width: 194mm; height: 281mm; margin: 12px auto; position: relative; overflow: hidden; background: #fff; border-radius: 7mm; border: 0.4mm solid #054d47; display: flex; flex-direction: column; }
    .urkunde .kopf { position: relative; height: 80mm; flex: none; background: linear-gradient(120deg, #021a18 0%, #054d47 62%, #0a6a60 100%); color: #fff; }
    .urkunde .kopf svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    .urkunde .logo { position: absolute; left: 14mm; top: 14mm; width: 52mm; height: 52mm; }
    .urkunde .kopftext { position: absolute; left: 74mm; top: 20mm; right: 10mm; }
    .urkunde .verein { font-size: 11pt; font-weight: bold; letter-spacing: 1.2mm; color: #ff8a4d; text-transform: uppercase; }
    .urkunde .wort { font-family: Oswald, "Arial Narrow", Arial, sans-serif; font-style: italic; font-weight: 700; font-size: 40pt; line-height: 1; letter-spacing: 0.8mm; margin-top: 3mm; text-transform: uppercase; }
    .urkunde .zeile { font-size: 11pt; margin-top: 3mm; color: #cfe5e1; letter-spacing: 0.4mm; }
    .urkunde .koerper { flex: 1; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 20mm 14mm 0; }
    .urkunde .platz { transform: skewX(-12deg); background: #ef470e; color: #fff; padding: 3.5mm 16mm 3mm; border-radius: 2mm; box-shadow: 2.2mm 2.2mm 0 #054d47; }
    .urkunde .platz span { display: inline-block; transform: skewX(12deg); font-family: Oswald, "Arial Narrow", Arial, sans-serif; font-style: italic; font-weight: 700; font-size: 38pt; letter-spacing: 1mm; text-transform: uppercase; line-height: 1.1; }
    .urkunde .fuer { margin-top: 20mm; font-size: 11pt; letter-spacing: 1.2mm; text-transform: uppercase; color: #6b7f7c; }
    .urkunde .name { margin-top: 5mm; font-family: Oswald, "Arial Narrow", Arial, sans-serif; font-style: italic; font-weight: 700; font-size: 36pt; line-height: 1.15; color: #054d47; overflow-wrap: anywhere; }
    .urkunde .balken { width: 50mm; height: 1.2mm; background: #ef470e; margin: 7mm 0 13mm; transform: skewX(-25deg); }
    .urkunde .beim { font-size: 13pt; color: #52615f; }
    .urkunde .turnier { margin-top: 3mm; font-family: Oswald, "Arial Narrow", Arial, sans-serif; font-style: italic; font-weight: 700; font-size: 22pt; color: #022320; }
    .urkunde .unten { margin-top: auto; width: 100%; padding: 0 14mm 6mm; box-sizing: border-box; }
    .urkunde .ort { font-size: 11pt; color: #3d4d4b; margin-bottom: 15mm; }
    .urkunde .unterschriften { display: flex; justify-content: space-between; gap: 22mm; }
    .urkunde .unterschriften div { flex: 1; border-top: 0.3mm solid #022320; padding-top: 1.5mm; font-size: 10pt; color: #3d4d4b; }
    .urkunde .fuss { position: relative; height: 15mm; flex: none; background: linear-gradient(120deg, #021a18 0%, #054d47 100%); color: #cfe5e1; font-size: 10pt; letter-spacing: 0.6mm; display: flex; align-items: center; padding-left: 14mm; }
    .urkunde .fuss svg { position: absolute; right: 0; top: 0; height: 100%; width: 90mm; }
    @media print {
      body > *:not(.urkunde-portal) { display: none !important; }
      .urkunde-portal { position: static !important; overflow: visible !important; background: #fff !important; }
      .urkunde-steuerung { display: none !important; }
      .urkunde { margin: 0 auto; break-after: page; page-break-after: always; }
      .urkunde:last-of-type { break-after: auto; page-break-after: auto; }
      @page { size: A4 portrait; margin: 8mm; }
    }
  `;

  return createPortal(
    <div className="urkunde-portal">
      <style>{css}</style>
      <div className="urkunde-steuerung">
        <button onClick={() => window.print()} style={{ background: COLORS.orange, color: "#fff", border: 0, borderRadius: 6, padding: "7px 14px", fontWeight: 700 }}>Drucken</button>
        <button onClick={onSchliessen} style={{ background: "#fff", border: "1px solid #ccc", borderRadius: 6, padding: "7px 14px" }}>Schließen</button>
        <label>Urkunden für{" "}
          <select value={umfang} onChange={(e) => setUmfang(e.target.value)}>
            <option value="1">Platz 1</option>
            <option value="3">Platz 1 bis 3</option>
            <option value="alle">Alle Teilnehmer</option>
          </select>
        </label>
        <label>Ort, Datum{" "}<input value={ortDatum} onChange={(e) => setOrtDatum(e.target.value)} style={{ width: 170 }} /></label>
        <label>Unterschrift links{" "}<input value={links} onChange={(e) => setLinks(e.target.value)} style={{ width: 110 }} /></label>
        <label>rechts{" "}<input value={rechts} onChange={(e) => setRechts(e.target.value)} style={{ width: 110 }} /></label>
        <span style={{ color: "#777" }}>{eintraege.length} Urkunde{eintraege.length === 1 ? "" : "n"}, je eine A4-Seite. Beim Drucken „Hintergrundgrafiken“ bzw. Farbdruck einschalten.</span>
      </div>
      {eintraege.map((e) => (
        <div key={e.platz} className="urkunde">
          <div className="kopf">
            <svg viewBox="0 0 194 80" preserveAspectRatio="none" aria-hidden="true">
              <path d="M122 80 C 148 66, 174 44, 194 32 L194 48 C 178 58, 162 70, 148 80 Z" fill="#ef470e" />
              <path d="M114 80 C 142 64, 170 40, 194 26 L194 29 C 172 43, 146 66, 120 80 Z" fill="#ffffff" fillOpacity="0.85" />
              <path d="M160 80 C 172 73, 184 66, 194 60 L194 80 Z" fill="#ff8a4d" fillOpacity="0.9" />
              <circle cx="40" cy="40" r="31" fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="0.6" />
            </svg>
            <img className="logo" src={URKUNDE_LOGO} alt="" />
            <div className="kopftext">
              <div className="verein">TTV 97 Kamenz e.V.</div>
              <div className="wort">Urkunde</div>
              <div className="zeile">Vereinsturnier</div>
            </div>
          </div>
          <div className="koerper">
            <div className="platz"><span>{e.platz}. Platz</span></div>
            <div className="fuer">verliehen an</div>
            <div className="name">{e.name}</div>
            <div className="balken" />
            <div className="beim">für die Leistung beim Turnier</div>
            <div className="turnier">{titel}</div>
            <div className="unten">
              <div className="ort">{ortDatum}</div>
              <div className="unterschriften"><div>{links}</div><div>{rechts}</div></div>
            </div>
          </div>
          <div className="fuss">
            ttv97-kamenz.de
            <svg viewBox="0 0 90 15" preserveAspectRatio="none" aria-hidden="true">
              <path d="M30 15 L52 0 L90 0 L90 15 Z" fill="#ef470e" />
              <path d="M22 15 L44 0 L47 0 L25 15 Z" fill="#ffffff" fillOpacity="0.85" />
            </svg>
          </div>
        </div>
      ))}
    </div>,
    document.body
  );
}

/* Spielzettel: 6 Felder pro A4-Seite (2 x 3), nichts auszuschneiden. Pro Tisch ein Feld; das ganze Blatt geht am Ende
   zum Schiedsrichter. Ohne "spiele" ist es ein leerer Vordruck, der vorab gedruckt und kopiert werden kann —
   Namen, Runde und Ergebnis werden dann von Hand eingetragen. */
function SpielzettelDruck({ titel, rundenName, saetzeProSpiel, spiele, onSchliessen }) {
  const leer = !spiele;
  const [tische, setTische] = useState("0"); // 0 = Tischnummer wird von Hand eingetragen (3 oder 4 Tische, je nach Turnier)
  const [blaetter, setBlaetter] = useState("2");
  const anzahlTische = Math.max(0, Math.floor(Number(tische) || 0));
  const anzahlBlaetter = Math.min(30, Math.max(1, Math.floor(Number(blaetter) || 1)));
  const satzZeilen = Array.from({ length: saetzeProSpiel }, (_, i) => i + 1);
  const gewinnsaetze = mehrheitSaetze(saetzeProSpiel);

  const felder = leer ? Array.from({ length: anzahlBlaetter * 6 }, (_, i) => ({ id: `leer-${i}` })) : spiele;
  const seiten = [];
  for (let i = 0; i < felder.length; i += 6) seiten.push(felder.slice(i, i + 6));

  const css = `
    .spielzettel-portal { position: fixed; inset: 0; z-index: 9999; background: #fff; overflow: auto; color: #000; font-family: Arial, Helvetica, sans-serif; }
    .spielzettel-steuerung { position: sticky; top: 0; z-index: 1; background: #F4F3EF; padding: 10px 14px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; border-bottom: 1px solid #ddd; font-size: 13px; }
    .spielzettel-seite { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: repeat(3, 92mm); width: 190mm; margin: 10px auto 24px; border: 0.2mm solid #999; box-sizing: border-box; }
    .spielzettel { box-sizing: border-box; height: 92mm; padding: 3mm 4.5mm 2.5mm; border: 0.25mm solid #444; font-size: 9pt; display: flex; flex-direction: column; overflow: hidden; }
    .spielzettel .kopf { display: flex; justify-content: space-between; gap: 4mm; font-size: 9pt; border-bottom: 0.3mm solid #000; padding-bottom: 1mm; margin-bottom: 2mm; }
    .spielzettel .namen { font-size: 9pt; line-height: 1.2; margin-bottom: 2mm; }
    .spielzettel .namen div { display: flex; align-items: flex-end; gap: 1.5mm; min-height: 7mm; }
    .spielzettel .namen .linie { flex: 1; border-bottom: 0.25mm solid #000; min-height: 5.5mm; }
    .spielzettel table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .spielzettel th, .spielzettel td { border: 0.25mm solid #000; text-align: center; padding: 0; height: 7mm; font-size: 9pt; }
    .spielzettel th { height: 5mm; font-weight: bold; }
    .spielzettel .ergebnis { margin-top: 2.5mm; font-size: 9pt; }
    .spielzettel .unterschrift { margin-top: auto; display: flex; gap: 5mm; font-size: 7.5pt; padding-top: 6mm; }
    .spielzettel .unterschrift div { flex: 1; border-top: 0.25mm solid #000; padding-top: 0.5mm; text-align: center; }
    @media print {
      body > *:not(.spielzettel-portal) { display: none !important; }
      .spielzettel-portal { position: static !important; overflow: visible !important; }
      .spielzettel-steuerung { display: none !important; }
      .spielzettel-seite { margin: 0 auto; border: 0; break-after: page; page-break-after: always; }
      .spielzettel-seite:last-child { break-after: auto; page-break-after: auto; }
      @page { size: A4 portrait; margin: 8mm; }
    }
  `;

  return createPortal(
    <div className="spielzettel-portal">
      <style>{css}</style>
      <div className="spielzettel-steuerung">
        <button onClick={() => window.print()} style={{ background: COLORS.orange, color: "#fff", border: 0, borderRadius: 6, padding: "7px 14px", fontWeight: 700 }}>Drucken</button>
        <button onClick={onSchliessen} style={{ background: "#fff", border: "1px solid #ccc", borderRadius: 6, padding: "7px 14px" }}>Schließen</button>
        {leer && (
          <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
            Blätter
            <input type="number" min={1} max={30} value={blaetter} onChange={(e) => setBlaetter(e.target.value)} style={{ width: 56, border: "1px solid #ccc", borderRadius: 6, padding: "5px 6px" }} />
          </label>
        )}
        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
          Tische
          <input type="number" min={0} value={tische} onChange={(e) => setTische(e.target.value)} style={{ width: 56, border: "1px solid #ccc", borderRadius: 6, padding: "5px 6px" }} />
          <span style={{ color: "#777" }}>(0 = Tischnummer von Hand; sonst werden die Nummern 1 bis n vorgedruckt)</span>
        </label>
        <span style={{ color: "#777" }}>
          {leer
            ? `Leerer Vordruck: ${anzahlBlaetter} Blatt, 6 Felder pro A4-Seite. Nichts ausschneiden — pro Tisch ein Feld, das ganze Blatt geht zum Schiedsrichter. Vorab drucken und kopieren.`
            : `${spiele.length} Spiele auf ${seiten.length} Blatt, 6 Felder pro A4-Seite. Nichts ausschneiden.`}
        </span>
      </div>
      {seiten.map((seite, si) => (
        <div key={si} className="spielzettel-seite">
          {seite.map((sp, fi) => {
            const nr = si * 6 + fi;
            return (
              <div key={sp.id} className="spielzettel">
                <div className="kopf">
                  <span><b>{titel}</b> · {leer ? "Runde ____" : rundenName}</span>
                  <span>Tisch {anzahlTische > 0 ? (nr % anzahlTische) + 1 : "____"}</span>
                </div>
                <div className="namen">
                  <div><b>A:</b>{leer ? <span className="linie" /> : <span>{sp.nameA}</span>}</div>
                  <div><b>B:</b>{leer ? <span className="linie" /> : <span>{sp.nameB}</span>}</div>
                </div>
                <table>
                  <thead>
                    <tr><th style={{ width: "16%" }}>Satz</th><th>A</th><th>B</th></tr>
                  </thead>
                  <tbody>
                    {satzZeilen.map((n) => (
                      <tr key={n}><td>{n}</td><td></td><td></td></tr>
                    ))}
                  </tbody>
                </table>
                <div className="ergebnis">Gewonnene Sätze (bis {gewinnsaetze}): A ____ : ____ B &nbsp;&nbsp; Sieger: ____</div>
                <div className="unterschrift"><div>Spieler A</div><div>Spieler B</div></div>
              </div>
            );
          })}
        </div>
      ))}
    </div>,
    document.body
  );
}

function SpielZeile({ spiel, nameA, nameB, saetzeProSpiel, darf, onSpeichern }) {
  const [bearbeiten, setBearbeiten] = useState(false);
  const [saetze, setSaetze] = useState([{ a: "", b: "" }]);
  const [validierungsFehler, setValidierungsFehler] = useState(null);

  if (spiel.ist_freilos) {
    return (
      <div className="py-3 flex items-center justify-between">
        <span className="text-sm text-gray-400">{nameA} — Freilos</span>
        <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "#F1F1EF", color: "#999" }}>Freilos</span>
      </div>
    );
  }

  if (spiel.gespielt && !bearbeiten) {
    const gewinnerA = spiel.saetze_a > spiel.saetze_b;
    return (
      <div className="py-3 flex items-center justify-between gap-2">
        <div className="text-sm">
          <span style={gewinnerA ? { fontWeight: 700, color: COLORS.petrol } : { color: COLORS.anthracite }}>{nameA}</span>
          <span className="text-gray-400"> vs </span>
          <span style={!gewinnerA ? { fontWeight: 700, color: COLORS.petrol } : { color: COLORS.anthracite }}>{nameB}</span>
          <div className="text-xs text-gray-400">{(spiel.saetze ?? []).map((s, i) => <span key={i} className="mr-2">{s.a}:{s.b}</span>)}</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-sm font-bold px-2 py-1 rounded-md" style={{ background: "#DDF0EA", color: COLORS.petrol }}>{spiel.saetze_a}:{spiel.saetze_b}</span>
          {darf && <button onClick={() => { setSaetze(spiel.saetze?.length ? spiel.saetze : [{ a: "", b: "" }]); setValidierungsFehler(null); setBearbeiten(true); }} className="text-gray-400 hover:text-gray-600"><Pencil size={14} /></button>}
        </div>
      </div>
    );
  }

  if (!darf) {
    return (
      <div className="py-3 flex items-center justify-between">
        <span className="text-sm">{nameA} <span className="text-gray-400">vs</span> {nameB}</span>
        <span className="text-xs text-gray-400">noch nicht gespielt</span>
      </div>
    );
  }

  const mehrheit = mehrheitSaetze(saetzeProSpiel);
  const letzterSatz = saetze[saetze.length - 1];
  const letzterSatzGueltig = istSatzGueltig(letzterSatz);
  const { saetze_a: bisherA, saetze_b: bisherB } = berechneMatchAusSaetzen(saetze.filter(istSatzGueltig));
  const spielBereitsEntschieden = Math.max(bisherA, bisherB) >= mehrheit;
  const darfNeuenSatzHinzufuegen = saetze.length < saetzeProSpiel && letzterSatzGueltig && !spielBereitsEntschieden;

  function punktAendern(index, seite, delta) {
    setSaetze(saetze.map((x, j) => {
      if (j !== index) return x;
      const aktuell = Number(x[seite]) || 0;
      return { ...x, [seite]: String(Math.max(0, aktuell + delta)) };
    }));
  }

  function ergebnisPruefenUndSpeichern() {
    setValidierungsFehler(null);
    const gueltig = saetze.filter((s) => s.a !== "" && s.b !== "");
    if (gueltig.length === 0) return;

    // 1) Jeder einzelne Satz muss einer echten Tischtennis-Satzendung entsprechen:
    // mindestens 11 Punkte UND mindestens 2 Punkte Vorsprung (bei 10:10 geht's weiter).
    for (let i = 0; i < gueltig.length; i++) {
      if (!istSatzGueltig(gueltig[i])) {
        setValidierungsFehler(`Satz ${i + 1}: Ein Satz endet erst, wenn eine Seite mindestens 11 Punkte UND 2 Punkte Vorsprung hat (z. B. 11:7 oder bei Verlängerung 13:11).`);
        return;
      }
    }

    // 2) Das Spiel darf erst als beendet gespeichert werden, wenn eine Seite wirklich
    // die nötige Mehrheit der Sätze erreicht hat (z. B. bei Best of 5 wirklich 3 Sätze).
    const { saetze_a, saetze_b } = berechneMatchAusSaetzen(gueltig);
    if (Math.max(saetze_a, saetze_b) !== mehrheit) {
      setValidierungsFehler(`Das Spiel ist erst entschieden, wenn eine Seite ${mehrheit} Sätze gewonnen hat (aktuell ${saetze_a}:${saetze_b}).`);
      return;
    }

    onSpeichern(gueltig);
    setBearbeiten(false);
  }

  function zahlFeld(index, seite) {
    const wert = saetze[index][seite];
    return (
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => punktAendern(index, seite, -1)} className="w-7 h-7 rounded-md border text-gray-500 shrink-0 flex items-center justify-center">−</button>
        <input
          type="number"
          min={0}
          value={wert}
          onChange={(e) => setSaetze(saetze.map((x, j) => (j === index ? { ...x, [seite]: e.target.value } : x)))}
          className="w-14 border rounded-md px-1 py-1 text-sm text-center"
        />
        <button type="button" onClick={() => punktAendern(index, seite, 1)} className="w-7 h-7 rounded-md border text-gray-500 shrink-0 flex items-center justify-center">+</button>
        <button
          type="button"
          onClick={() => {
            const gegnerseite = seite === "a" ? "b" : "a";
            setSaetze(saetze.map((x, j) => (j === index ? { ...x, [seite]: "11", [gegnerseite]: "9" } : x)));
          }}
          className="text-[10px] px-1.5 py-1 rounded-md border text-gray-500 shrink-0"
        >
          11
        </button>
      </div>
    );
  }

  return (
    <div className="py-3">
      <p className="text-sm mb-2">{nameA} <span className="text-gray-400">vs</span> {nameB}</p>
      <div className="space-y-2">
        {saetze.map((s, i) => {
          const istLetzter = i === saetze.length - 1;
          const gueltig = istSatzGueltig(s);
          return (
            <div key={i} className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-gray-400 w-12">Satz {i + 1}</span>
              {zahlFeld(i, "a")}
              <span className="text-gray-400">:</span>
              {zahlFeld(i, "b")}
              {istLetzter && (
                <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0" style={gueltig ? { background: COLORS.petrol } : { background: "#E5E3DD" }}>
                  {gueltig && <Check size={12} color="white" />}
                </span>
              )}
              {saetze.length > 1 && <button onClick={() => setSaetze(saetze.filter((_, j) => j !== i))} className="text-gray-300"><X size={14} /></button>}
            </div>
          );
        })}
      </div>
      {validierungsFehler && <p className="text-xs mt-2" style={{ color: COLORS.orangeDeep }}>{validierungsFehler}</p>}
      <div className="flex gap-2 mt-2 items-center">
        {saetze.length < saetzeProSpiel && !spielBereitsEntschieden && (
          <button
            onClick={() => darfNeuenSatzHinzufuegen && setSaetze([...saetze, { a: "", b: "" }])}
            disabled={!darfNeuenSatzHinzufuegen}
            className="text-xs underline"
            style={darfNeuenSatzHinzufuegen ? { color: COLORS.petrol } : { color: "#C7C5BE", textDecoration: "none", cursor: "not-allowed" }}
            title={darfNeuenSatzHinzufuegen ? "" : "Erst den aktuellen Satz gültig abschließen"}
          >
            + Satz
          </button>
        )}
        <button onClick={ergebnisPruefenUndSpeichern} className="text-xs px-3 py-1 rounded-md text-white font-semibold ml-auto" style={{ background: COLORS.orange }}>
          Ergebnis speichern
        </button>
        {bearbeiten && <button onClick={() => { setBearbeiten(false); setValidierungsFehler(null); }} className="text-xs px-3 py-1 rounded-md border">Abbrechen</button>}
      </div>
      <p className="text-[11px] text-gray-400 mt-1">Wer zuerst {mehrheit} Sätze gewinnt (je Satz mind. 11 Punkte, mind. 2 Punkte Vorsprung), gewinnt das Spiel.</p>
    </div>
  );
}

/* ---------- App-Shell ---------- */

const NAV_BASIS = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "tabelle", label: "Tabelle", icon: Table2 },
  { key: "ergebnisse", label: "Ergebnisse", icon: Trophy },
  { key: "berichte", label: "Spielberichte", icon: Newspaper },
  { key: "planung", label: "Spielerplanung", icon: ShieldCheck },
  { key: "analyse", label: "Analyse", icon: TrendingUp },
  { key: "turniere", label: "Vereinsturniere", icon: Award },
  { key: "kalender", label: "Kalender", icon: CalendarDays },
  { key: "kader", label: "Kader", icon: Users },
  { key: "umfragen", label: "Umfragen", icon: Vote },
  { key: "nachrichten", label: "Nachrichten", icon: MessageSquare },
  { key: "einstellungen", label: "Einstellungen", icon: Settings },
];

/* ---------- Konto kündigen ----------
   Spieler stellen den Antrag selbst; löschen darf ihn nur ein Admin oder der
   Mannschaftsführer. So kann niemand versehentlich oder im Affekt seinen Zugang
   verlieren, und die Mannschaftsführung erfährt zuverlässig davon. */

function KontoKuendigung({ profil }) {
  const [antrag, setAntrag] = useState(null);
  const [ladend, setLadend] = useState(true);
  const [formOffen, setFormOffen] = useState(false);
  const [grund, setGrund] = useState("");
  const [senden, setSenden] = useState(false);
  const [fehler, setFehler] = useState(null);

  async function laden() {
    setLadend(true);
    const { data } = await supabase
      .from("konto_loeschungen")
      .select("*")
      .eq("spieler_id", profil.id)
      .eq("status", "offen")
      .maybeSingle();
    setAntrag(data ?? null);
    setLadend(false);
  }

  useEffect(() => { laden(); }, [profil.id]);

  async function beantragen() {
    setFehler(null);
    setSenden(true);
    const { error } = await supabase.from("konto_loeschungen").insert({
      spieler_id: profil.id,
      spieler_name: `${profil.vorname} ${profil.nachname}`,
      spieler_email: profil.email,
      mannschaft_id: profil.mannschaft_id ?? null,
      grund: grund.trim() || null,
      status: "offen",
    });
    setSenden(false);
    if (error) return setFehler(error.message);
    setFormOffen(false);
    setGrund("");
    laden();
  }

  async function zurueckziehen() {
    setFehler(null);
    const { error } = await supabase.from("konto_loeschungen").delete().eq("id", antrag.id);
    if (error) return setFehler(error.message);
    laden();
  }

  if (ladend) return null;

  return (
    <div className="bg-white rounded-lg border p-5">
      <SectionLabel icon={LogOut}>Konto kündigen</SectionLabel>

      {antrag ? (
        <>
          <div className="p-3 rounded-md text-sm mb-3" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
            <p className="font-semibold">Deine Kündigung liegt zur Bestätigung vor.</p>
            <p className="text-xs mt-1">
              Eingereicht am {formatDatum(antrag.erstellt_am)}. Sobald ein Administrator oder dein Mannschaftsführer
              sie bestätigt, werden dein Zugang und alle deine Daten gelöscht. Bis dahin kannst du die App normal weiter nutzen.
            </p>
          </div>
          <button onClick={zurueckziehen} className="px-4 py-2 rounded-md text-sm font-semibold border" style={{ borderColor: COLORS.petrol, color: COLORS.petrol }}>
            Kündigung zurückziehen
          </button>
        </>
      ) : formOffen ? (
        <>
          <p className="text-sm text-gray-600 mb-3">
            Mit der Kündigung werden dein Zugang, dein Profil, deine Rückmeldungen und deine Nachrichten
            vollständig gelöscht. Das lässt sich danach nicht rückgängig machen.
          </p>
          <label className="block text-xs text-gray-500 mb-1">Grund (optional)</label>
          <textarea
            value={grund}
            onChange={(e) => setGrund(e.target.value)}
            rows={3}
            placeholder="Magst du kurz sagen, warum? Hilft uns, die App besser zu machen."
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
          />
          {fehler && <p className="text-xs mb-2" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
          <div className="flex gap-2">
            <button
              onClick={beantragen}
              disabled={senden}
              className="px-4 py-2 rounded-md text-white text-sm font-semibold"
              style={{ background: COLORS.orangeDeep, opacity: senden ? 0.6 : 1 }}
            >
              {senden ? "Sende…" : "Kündigung einreichen"}
            </button>
            <button onClick={() => { setFormOffen(false); setFehler(null); }} className="px-4 py-2 rounded-md text-sm border">
              Abbrechen
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-gray-600 mb-3">
            Du möchtest die App nicht mehr nutzen? Dann kannst du hier die Löschung deines Kontos beantragen.
            Ein Administrator oder dein Mannschaftsführer bestätigt sie, danach sind alle deine Daten entfernt.
          </p>
          <button onClick={() => setFormOffen(true)} className="px-4 py-2 rounded-md text-sm font-semibold border" style={{ borderColor: COLORS.orangeDeep, color: COLORS.orangeDeep }}>
            Konto kündigen
          </button>
        </>
      )}
    </div>
  );
}

function KuendigungsAntraege({ profil, onErledigt }) {
  const [antraege, setAntraege] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [bearbeiteId, setBearbeiteId] = useState(null);
  const [fehler, setFehler] = useState(null);

  async function laden() {
    setLadend(true);
    const { data } = await supabase
      .from("konto_loeschungen")
      .select("*")
      .eq("status", "offen")
      .order("erstellt_am");
    setAntraege(data ?? []);
    setLadend(false);
  }

  useEffect(() => { laden(); }, [profil.id]);

  async function bestaetigen(antrag) {
    setFehler(null);
    setBearbeiteId(antrag.id);
    const { data, error } = await supabase.functions.invoke("delete-spieler", { body: { spielerId: antrag.spieler_id } });
    if (error || data?.error) {
      setBearbeiteId(null);
      setFehler(await echteFehlermeldung(error, data));
      return;
    }
    // Antrag als erledigt vermerken — der Eintrag bleibt als Nachweis bestehen
    await supabase
      .from("konto_loeschungen")
      .update({ status: "bestaetigt", bearbeitet_von: profil.id, bearbeitet_am: new Date().toISOString() })
      .eq("id", antrag.id);
    setBearbeiteId(null);
    laden();
    onErledigt?.();
  }

  async function ablehnen(antrag) {
    setFehler(null);
    setBearbeiteId(antrag.id);
    await supabase
      .from("konto_loeschungen")
      .update({ status: "abgelehnt", bearbeitet_von: profil.id, bearbeitet_am: new Date().toISOString() })
      .eq("id", antrag.id);
    setBearbeiteId(null);
    laden();
  }

  if (ladend || antraege.length === 0) return null;

  return (
    <div className="bg-white rounded-lg border p-5 mb-6" style={{ borderColor: COLORS.orangeDeep }}>
      <SectionLabel icon={AlertTriangle}>Offene Kündigungen ({antraege.length})</SectionLabel>
      <p className="text-xs text-gray-500 mb-3">
        Diese Spieler haben die Löschung ihres Kontos beantragt. Mit der Bestätigung werden Zugang und
        alle Daten endgültig entfernt — bitte vorher kurz Rücksprache halten.
      </p>
      {fehler && <p className="text-xs mb-3 p-2 rounded-md" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>{fehler}</p>}
      <div className="divide-y">
        {antraege.map((a) => (
          <div key={a.id} className="py-3 first:pt-0 last:pb-0">
            <p className="text-sm font-medium" style={{ color: COLORS.anthracite }}>{a.spieler_name}</p>
            <p className="text-xs text-gray-400">{a.spieler_email} · eingereicht am {formatDatum(a.erstellt_am)}</p>
            {a.grund && <p className="text-sm text-gray-600 mt-1 italic">„{a.grund}"</p>}
            <div className="flex flex-wrap gap-2 mt-2">
              <button
                onClick={() => bestaetigen(a)}
                disabled={bearbeiteId === a.id}
                className="px-3 py-1.5 rounded-md text-white text-xs font-semibold"
                style={{ background: COLORS.orangeDeep, opacity: bearbeiteId === a.id ? 0.6 : 1 }}
              >
                {bearbeiteId === a.id ? "Lösche…" : "Kündigung bestätigen und löschen"}
              </button>
              <button
                onClick={() => ablehnen(a)}
                disabled={bearbeiteId === a.id}
                className="px-3 py-1.5 rounded-md text-xs font-semibold border"
              >
                Erledigt, Spieler bleibt
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Kleine Auswahl — bewusst knapp, damit sie auf dem Handy in zwei Reihen passt
const SMILEYS = ["🙂", "😄", "😅", "😉", "😎", "👍", "👎", "🙏", "💪", "🏓", "🎉", "🔥", "😬", "😢", "❤️", "⏰", "✅", "❌"];

/* ---------- Text mit anklickbaren Links ----------
   Erkennt Web- und Mail-Adressen im Fließtext und macht sie anklickbar. Der Text
   wird dabei nicht als HTML ausgewertet, sondern in Stücke zerlegt — damit kann
   niemand über einen Beitrag fremden Code einschleusen. */

const LINK_MUSTER = /(https?:\/\/[^\s<]+|www\.[^\s<]+|[\w.+-]+@[\w-]+\.[\w.-]+)/gi;

function TextMitLinks({ text, farbe }) {
  const teile = String(text ?? "").split(LINK_MUSTER);
  return (
    <>
      {teile.map((teil, i) => {
        if (!teil) return null;
        const istMail = /^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(teil);
        const istWeb = /^(https?:\/\/|www\.)/i.test(teil);
        if (!istMail && !istWeb) return <span key={i}>{teil}</span>;

        // Satzzeichen am Ende gehören zum Satz, nicht zur Adresse
        const treffer = teil.match(/[.,;:!?)]+$/);
        const endung = treffer ? treffer[0] : "";
        const adresse = endung ? teil.slice(0, -endung.length) : teil;
        const ziel = istMail ? `mailto:${adresse}` : adresse.startsWith("http") ? adresse : `https://${adresse}`;

        return (
          <span key={i}>
            <a
              href={ziel}
              target="_blank"
              rel="noreferrer noopener"
              className="underline break-all"
              style={{ color: farbe ?? COLORS.petrol }}
            >
              {adresse}
            </a>
            {endung}
          </span>
        );
      })}
    </>
  );
}

/* ---------- Neuigkeiten (News) auf dem Dashboard ----------
   Sichtbar für alle. Schreiben, ändern und löschen dürfen nur Admins sowie
   Mannschaftsführer und ihre Stellvertreter. Angezeigt werden zunächst die drei
   jüngsten Beiträge, ältere lassen sich aufklappen. */

const NEWS_SICHTBAR = 3;

/* ---------- Bilder bei den Neuigkeiten ----------
   Fotos vom Handy sind oft 5 MB und mehr. Sie werden deshalb vor dem Hochladen im Browser auf höchstens
   1600 Pixel Kantenlänge verkleinert (ca. 300-500 KB) und liegen im öffentlichen Speicher "news-bilder". */
const NEWS_BILD_SPEICHER = "news-bilder";
const NEWS_MAX_BILDER = 8;

async function bildVerkleinern(datei, maxKante = 1600, qualitaet = 0.82) {
  const bild = await new Promise((ok, fehl) => {
    const url = URL.createObjectURL(datei);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); fehl(new Error(`„${datei.name}“ konnte nicht als Bild gelesen werden.`)); };
    img.src = url;
  });
  const faktor = Math.min(1, maxKante / Math.max(bild.naturalWidth, bild.naturalHeight));
  const breite = Math.max(1, Math.round(bild.naturalWidth * faktor));
  const hoehe = Math.max(1, Math.round(bild.naturalHeight * faktor));
  const leinwand = document.createElement("canvas");
  leinwand.width = breite;
  leinwand.height = hoehe;
  const stift = leinwand.getContext("2d");
  stift.fillStyle = "#ffffff";
  stift.fillRect(0, 0, breite, hoehe);
  stift.drawImage(bild, 0, 0, breite, hoehe);
  return new Promise((ok, fehl) =>
    leinwand.toBlob((blob) => (blob ? ok(blob) : fehl(new Error("Das Bild konnte nicht verkleinert werden."))), "image/jpeg", qualitaet)
  );
}

async function newsBilderLoeschen(urls) {
  const pfade = (urls ?? [])
    .map((u) => String(u).split(`/${NEWS_BILD_SPEICHER}/`)[1])
    .filter(Boolean)
    .map((t) => decodeURIComponent(t.split("?")[0]));
  if (pfade.length > 0) await supabase.storage.from(NEWS_BILD_SPEICHER).remove(pfade);
}

// Großansicht: tippen zum Weiterblättern, X zum Schließen
function Bildbetrachter({ bilder, start, onSchliessen }) {
  const [index, setIndex] = useState(start);
  const weiter = (richtung) => setIndex((i) => (i + richtung + bilder.length) % bilder.length);
  return createPortal(
    <div
      onClick={onSchliessen}
      style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(0,0,0,0.88)", display: "flex", alignItems: "center", justifyContent: "center" }}
    >
      <img src={bilder[index]} alt="" onClick={(e) => { e.stopPropagation(); if (bilder.length > 1) weiter(1); }} style={{ maxWidth: "96vw", maxHeight: "88vh", objectFit: "contain" }} />
      <button onClick={onSchliessen} aria-label="Schließen" style={{ position: "absolute", top: 14, right: 16, color: "#fff", background: "rgba(0,0,0,0.4)", border: 0, borderRadius: 20, width: 36, height: 36, fontSize: 20 }}>×</button>
      {bilder.length > 1 && (
        <>
          <button onClick={(e) => { e.stopPropagation(); weiter(-1); }} aria-label="Zurück" style={{ position: "absolute", left: 10, color: "#fff", background: "rgba(0,0,0,0.4)", border: 0, borderRadius: 20, width: 40, height: 40, fontSize: 22 }}>‹</button>
          <button onClick={(e) => { e.stopPropagation(); weiter(1); }} aria-label="Weiter" style={{ position: "absolute", right: 10, color: "#fff", background: "rgba(0,0,0,0.4)", border: 0, borderRadius: 20, width: 40, height: 40, fontSize: 22 }}>›</button>
          <span style={{ position: "absolute", bottom: 14, color: "#fff", fontSize: 13 }}>{index + 1} / {bilder.length}</span>
        </>
      )}
    </div>,
    document.body
  );
}

function News({ profil }) {
  const [beitraege, setBeitraege] = useState([]);
  const [autoren, setAutoren] = useState({});
  const [mannschaften, setMannschaften] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [alleZeigen, setAlleZeigen] = useState(false);
  const [formOffen, setFormOffen] = useState(false);
  const [bearbeiteId, setBearbeiteId] = useState(null);
  const [form, setForm] = useState({ titel: "", inhalt: "", mannschaftId: "", bilder: [] });
  const [urspruenglicheBilder, setUrspruenglicheBilder] = useState([]); // Bilder, die schon im gespeicherten Beitrag stehen
  const [bildLaeuft, setBildLaeuft] = useState(false);
  const [betrachter, setBetrachter] = useState(null);
  const [loeschenBestaetigung, setLoeschenBestaetigung] = useState(null);
  const [speichernLadend, setSpeichernLadend] = useState(false);
  const [fehler, setFehler] = useState(null);

  const darfSchreiben = profil.ist_admin || istTeamLeiter(profil) || profil.darf_news === true;
  // Admins, Mannschaftsführer, Stellvertreter und Personen mit der Zusatzberechtigung dürfen für jede Mannschaft und
  // den ganzen Verein schreiben, alle anderen nur für die eigene Mannschaft
  const darfFuerAlle = Boolean(profil.ist_admin || istTeamLeiter(profil) || profil.darf_news_alle === true);

  async function laden() {
    setLadend(true);
    const [{ data: news }, { data: personen }, { data: teams }] = await Promise.all([
      supabase.from("news").select("*").eq("art", "neuigkeit").order("erstellt_am", { ascending: false }),
      supabase.from("profiles").select("id, vorname, nachname, avatar_url"),
      supabase.from("mannschaften").select("id, name, hierarchie_stufe"),
    ]);
    setBeitraege(news ?? []);
    setAutoren(Object.fromEntries((personen ?? []).map((p) => [p.id, p])));
    setMannschaften(sortiereMannschaften(teams));
    setLadend(false);
  }

  useEffect(() => { laden(); }, [profil.id]);

  function formularOeffnen(beitrag) {
    setFehler(null);
    if (beitrag) {
      setBearbeiteId(beitrag.id);
      const vorhandene = Array.isArray(beitrag.bilder) ? beitrag.bilder : [];
      setUrspruenglicheBilder(vorhandene);
      setForm({ titel: beitrag.titel, inhalt: beitrag.inhalt, mannschaftId: beitrag.mannschaft_id ?? "", bilder: vorhandene });
    } else {
      setBearbeiteId(null);
      setUrspruenglicheBilder([]);
      // Wer nur für die eigene Mannschaft schreiben darf, startet mit ihr; wer für alle schreiben darf, mit dem ganzen Verein
      setForm({ titel: "", inhalt: "", mannschaftId: darfFuerAlle ? "" : (profil.mannschaft_id ?? ""), bilder: [] });
    }
    setFormOffen(true);
  }

  async function bilderHinzufuegen(dateien) {
    const liste = Array.from(dateien ?? []);
    if (liste.length === 0) return;
    setFehler(null);
    setBildLaeuft(true);
    const neu = [];
    for (const datei of liste) {
      if (form.bilder.length + neu.length >= NEWS_MAX_BILDER) {
        setFehler(`Pro Beitrag sind höchstens ${NEWS_MAX_BILDER} Bilder möglich.`);
        break;
      }
      try {
        if (!String(datei.type).startsWith("image/")) throw new Error(`„${datei.name}“ ist kein Bild.`);
        const blob = await bildVerkleinern(datei);
        const pfad = `${profil.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const { error } = await supabase.storage.from(NEWS_BILD_SPEICHER).upload(pfad, blob, { contentType: "image/jpeg" });
        if (error) throw new Error(`Das Bild konnte nicht hochgeladen werden: ${error.message}${/bucket|not found|row-level/i.test(error.message) ? " — bitte turniere-und-bilder.sql ausführen." : ""}`);
        neu.push(supabase.storage.from(NEWS_BILD_SPEICHER).getPublicUrl(pfad).data.publicUrl);
      } catch (e) {
        setFehler(String(e?.message ?? e));
      }
    }
    if (neu.length > 0) setForm((f) => ({ ...f, bilder: [...f.bilder, ...neu] }));
    setBildLaeuft(false);
  }

  // Ein Bild, das erst in diesem Formular hochgeladen wurde, verschwindet sofort; ein bereits veröffentlichtes erst beim Speichern
  async function bildEntfernen(url) {
    setForm((f) => ({ ...f, bilder: f.bilder.filter((u) => u !== url) }));
    if (!urspruenglicheBilder.includes(url)) await newsBilderLoeschen([url]);
  }

  async function formularSchliessen() {
    const verwaist = form.bilder.filter((u) => !urspruenglicheBilder.includes(u));
    if (verwaist.length > 0) await newsBilderLoeschen(verwaist);
    setFormOffen(false);
    setBearbeiteId(null);
    setFehler(null);
  }

  async function speichern() {
    setFehler(null);
    if (!form.titel.trim() || !form.inhalt.trim()) return setFehler("Bitte Überschrift und Text ausfüllen.");
    setSpeichernLadend(true);
    const werte = {
      titel: form.titel.trim(),
      inhalt: form.inhalt.trim(),
      mannschaft_id: form.mannschaftId || null,
    };
    // Die Spalte "bilder" wird nur angefasst, wenn Bilder im Spiel sind — Beiträge ohne Bild gehen also auch ohne die Datenbankänderung
    if (form.bilder.length > 0 || urspruenglicheBilder.length > 0) werte.bilder = form.bilder;
    const ergebnis = bearbeiteId
      ? await supabase.from("news").update({ ...werte, aktualisiert_am: new Date().toISOString() }).eq("id", bearbeiteId)
      : await supabase.from("news").insert({ ...werte, autor_id: profil.id, art: "neuigkeit" }).select("id").single();
    const { error } = ergebnis;
    if (!error) {
      const entfernt = urspruenglicheBilder.filter((u) => !form.bilder.includes(u));
      if (entfernt.length > 0) newsBilderLoeschen(entfernt);
    }

    // Nur bei neuen Beiträgen benachrichtigen, nicht bei jeder Korrektur
    if (!bearbeiteId && !error && ergebnis.data?.id) {
      supabase.functions.invoke("notify-beitrag", { body: { beitragId: ergebnis.data.id } }); // bewusst nicht awaited
    }
    setSpeichernLadend(false);
    if (error) return setFehler(error.message);
    setFormOffen(false);
    setBearbeiteId(null);
    laden();
  }

  async function loeschen(id) {
    if (loeschenBestaetigung !== id) return setLoeschenBestaetigung(id);
    const beitrag = beitraege.find((b) => b.id === id);
    const { error } = await supabase.from("news").delete().eq("id", id);
    setLoeschenBestaetigung(null);
    if (error) return setFehler(error.message);
    if (Array.isArray(beitrag?.bilder) && beitrag.bilder.length > 0) newsBilderLoeschen(beitrag.bilder);
    laden();
  }

  const sichtbare = alleZeigen ? beitraege : beitraege.slice(0, NEWS_SICHTBAR);
  const weitere = beitraege.length - NEWS_SICHTBAR;

  return (
    <div className="bg-white rounded-lg border p-5">
      <div className="flex items-center justify-between mb-3">
        <SectionLabel icon={Newspaper}>Neuigkeiten aus dem Verein</SectionLabel>
        {darfSchreiben && !formOffen && (
          <button
            onClick={() => formularOeffnen(null)}
            className="text-xs px-3 py-1.5 rounded-md text-white font-semibold flex items-center gap-1 shrink-0"
            style={{ background: COLORS.orange }}
          >
            <Plus size={13} /> Beitrag schreiben
          </button>
        )}
      </div>

      {formOffen && (
        <div className="mb-4 p-3 rounded-md border" style={{ background: COLORS.paper }}>
          <label className="block text-xs text-gray-500 mb-1">Überschrift</label>
          <input
            value={form.titel}
            onChange={(e) => setForm({ ...form, titel: e.target.value })}
            placeholder="z. B. Hallenzeiten in den Ferien"
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
          />
          <label className="block text-xs text-gray-500 mb-1">Text</label>
          <textarea
            value={form.inhalt}
            onChange={(e) => setForm({ ...form, inhalt: e.target.value })}
            rows={4}
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
          />
          <label className="block text-xs text-gray-500 mb-1">Bilder (optional, bis zu {NEWS_MAX_BILDER})</label>
          <div className="flex flex-wrap gap-2 mb-3">
            {form.bilder.map((url) => (
              <div key={url} className="relative w-20 h-20 rounded-md overflow-hidden bg-gray-100">
                <img src={url} alt="" className="w-full h-full object-cover" />
                <button
                  onClick={() => bildEntfernen(url)}
                  aria-label="Bild entfernen"
                  className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full flex items-center justify-center text-white"
                  style={{ background: "rgba(0,0,0,0.55)" }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
            {form.bilder.length < NEWS_MAX_BILDER && (
              <label
                className="w-20 h-20 rounded-md border-2 border-dashed flex flex-col items-center justify-center text-[11px] text-gray-400 cursor-pointer"
                style={{ opacity: bildLaeuft ? 0.5 : 1 }}
              >
                {bildLaeuft ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />}
                {bildLaeuft ? "Lade…" : "Bild"}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  disabled={bildLaeuft}
                  onChange={(e) => { bilderHinzufuegen(e.target.files); e.target.value = ""; }}
                />
              </label>
            )}
          </div>
          <label className="block text-xs text-gray-500 mb-1">Für wen ist der Beitrag?</label>
          <select
            value={form.mannschaftId}
            onChange={(e) => setForm({ ...form, mannschaftId: e.target.value })}
            disabled={!darfFuerAlle}
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
            style={{ opacity: darfFuerAlle ? 1 : 0.7 }}
          >
            <option value="">Ganzer Verein</option>
            {mannschaften.map((m) => <option key={m.id} value={m.id}>Nur {m.name}</option>)}
          </select>
          {!darfFuerAlle && (
            <p className="text-[11px] text-gray-400 mb-3">
              Du schreibst für deine eigene Mannschaft. Beiträge für andere Mannschaften oder den ganzen Verein kann ein Admin anlegen — oder er gibt dir diese Berechtigung.
            </p>
          )}
          {fehler && <p className="text-xs mb-2" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
          <div className="flex gap-2">
            <button
              onClick={speichern}
              disabled={speichernLadend || bildLaeuft}
              className="px-4 py-2 rounded-md text-white text-sm font-semibold"
              style={{ background: COLORS.orange, opacity: speichernLadend ? 0.6 : 1 }}
            >
              {speichernLadend ? "Speichere…" : bearbeiteId ? "Änderungen speichern" : "Veröffentlichen"}
            </button>
            <button onClick={formularSchliessen} className="px-4 py-2 rounded-md text-sm border">
              Abbrechen
            </button>
          </div>
        </div>
      )}

      {betrachter && <Bildbetrachter bilder={betrachter.bilder} start={betrachter.index} onSchliessen={() => setBetrachter(null)} />}

      {ladend ? (
        <p className="text-sm text-gray-400">Lade Neuigkeiten…</p>
      ) : beitraege.length === 0 ? (
        <p className="text-sm text-gray-400">
          {darfSchreiben ? "Noch keine Beiträge — schreib den ersten." : "Aktuell gibt es keine Neuigkeiten."}
        </p>
      ) : (
        <>
          <div className="space-y-4">
            {sichtbare.map((b) => {
              const autor = autoren[b.autor_id];
              const team = mannschaften.find((m) => m.id === b.mannschaft_id);
              return (
                <div key={b.id} className="border-b last:border-b-0 pb-4 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm" style={{ color: COLORS.anthracite }}>{b.titel}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-gray-400">
                        <span>{new Date(b.erstellt_am).toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" })}</span>
                        {autor && <span>· {autor.vorname} {autor.nachname}</span>}
                        {team && (
                          <span className="px-1.5 py-0.5 rounded-full" style={{ background: "#E4F2EE", color: COLORS.petrol }}>
                            {team.name}
                          </span>
                        )}
                        {b.aktualisiert_am && <span>· bearbeitet</span>}
                      </div>
                    </div>
                    {darfSchreiben && (
                      <div className="flex items-center gap-2 shrink-0">
                        {loeschenBestaetigung === b.id ? (
                          <>
                            <span className="text-xs text-gray-500">Löschen?</span>
                            <button onClick={() => loeschen(b.id)} className="text-xs px-2 py-1 rounded-md text-white" style={{ background: COLORS.orangeDeep }}>Ja</button>
                            <button onClick={() => setLoeschenBestaetigung(null)} className="text-xs px-2 py-1 rounded-md border">Nein</button>
                          </>
                        ) : (
                          <>
                            <button onClick={() => formularOeffnen(b)} className="text-gray-400 hover:text-gray-600"><Pencil size={14} /></button>
                            <button onClick={() => loeschen(b.id)} style={{ color: COLORS.orangeDeep }}><Trash2 size={14} /></button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="text-sm text-gray-600 mt-2 whitespace-pre-wrap">
                    <TextMitLinks text={b.inhalt} />
                  </p>
                  {Array.isArray(b.bilder) && b.bilder.length > 0 && (
                    <div className={`mt-3 grid gap-2 ${b.bilder.length === 1 ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3"}`}>
                      {b.bilder.map((url, i) => (
                        <button
                          key={url}
                          onClick={() => setBetrachter({ bilder: b.bilder, index: i })}
                          className="block overflow-hidden rounded-md bg-gray-100"
                          aria-label="Bild vergrößern"
                        >
                          <img src={url} alt="" loading="lazy" className={`w-full object-cover ${b.bilder.length === 1 ? "max-h-80" : "h-32 sm:h-36"}`} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {weitere > 0 && (
            <button
              onClick={() => setAlleZeigen(!alleZeigen)}
              className="text-xs mt-4 flex items-center gap-1 font-semibold"
              style={{ color: COLORS.petrol }}
            >
              {alleZeigen ? "Ältere Beiträge ausblenden" : `${weitere} ältere ${weitere === 1 ? "Beitrag" : "Beiträge"} anzeigen`}
              <ChevronRight size={13} style={{ transform: alleZeigen ? "rotate(-90deg)" : "rotate(90deg)" }} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- Spielberichte ----------
   Eigener Menüpunkt statt Dashboard: Die Berichte sind lang, auf dem Dashboard
   haben sie alles andere erschlagen. Dort steht jetzt nur noch ein Hinweis mit
   Sprung hierher. Gespeichert werden sie in derselben Tabelle wie die
   Neuigkeiten, unterschieden über die Spalte "art".
   Schreibrecht wie bei Neuigkeiten — eine zusätzliche Berechtigung wäre eine
   weitere Stellschraube, die gepflegt werden müsste, ohne echten Gewinn. */

function darfBerichteSchreiben(profil) {
  return profil.ist_admin || istTeamLeiter(profil) || profil.darf_news === true;
}

function Spielberichte({ profil, zielBerichtId, onZielVerbraucht }) {
  const [status, setStatus] = useState(null);
  const [aktualisiertLadend, setAktualisiertLadend] = useState(false);
  const [berichte, setBerichte] = useState([]);
  const [autoren, setAutoren] = useState({});
  const [mannschaften, setMannschaften] = useState([]);
  const [ladend, setLadend] = useState(true);
  const [filter, setFilter] = useState("alle");
  const [formOffen, setFormOffen] = useState(false);
  const [bearbeiteId, setBearbeiteId] = useState(null);
  const [form, setForm] = useState({ titel: "", inhalt: "", mannschaftId: "" });
  const [loeschenBestaetigung, setLoeschenBestaetigung] = useState(null);
  const [speichernLadend, setSpeichernLadend] = useState(false);
  const [fehler, setFehler] = useState(null);

  const darfSchreiben = darfBerichteSchreiben(profil);

  async function laden() {
    setLadend(true);
    const [{ data: daten }, { data: personen }, { data: teams }] = await Promise.all([
      supabase.from("news").select("*").eq("art", "spielbericht").order("erstellt_am", { ascending: false }),
      supabase.from("profiles").select("id, vorname, nachname"),
      supabase.from("mannschaften").select("id, name, hierarchie_stufe"),
    ]);
    setBerichte(daten ?? []);
    setAutoren(Object.fromEntries((personen ?? []).map((p) => [p.id, p])));
    setMannschaften(sortiereMannschaften(teams));
    setLadend(false);
  }

  // Die Berichte werden auf der Vereinsseite geschrieben. Hier holt die App neue ab und legt sie an; für jeden
  // neuen Bericht geht die Benachrichtigung an alle, die sie möchten (macht die Function).
  async function vonVereinsseiteHolen({ automatisch = false } = {}) {
    autoAktualisierungMerken("spielberichte");
    if (!automatisch) { setFehler(null); setStatus(null); }
    setAktualisiertLadend(true);
    const { data, error } = await supabase.functions.invoke("fetch-spielberichte", { body: {} });
    setAktualisiertLadend(false);
    if (error || data?.error) {
      if (!automatisch) setFehler(await echteFehlermeldung(error, data));
      return;
    }
    setStatus(abrufStatus({ ...data, quelle: "vereinsseite" }));
    if (data?.neu > 0 || data?.aktualisiert > 0) laden();
  }

  useEffect(() => {
    laden();
    if (autoAktualisierungFaellig("spielberichte")) vonVereinsseiteHolen({ automatisch: true });
  }, [profil.id]);

  // Vom Dashboard herübergesprungen: zum Bericht
  useEffect(() => {
    if (zielBerichtId === "neu") {
      onZielVerbraucht?.();
      return;
    }
    if (!zielBerichtId || berichte.length === 0) return;
    const treffer = berichte.find((b) => b.id === zielBerichtId);
    if (treffer) setFilter(treffer.mannschaft_id ?? "alle");
    const feld = document.getElementById(`bericht-${zielBerichtId}`);
    if (feld) feld.scrollIntoView({ behavior: "smooth", block: "start" });
    // Markierung nach kurzer Zeit zurücknehmen, sonst bleibt sie dauerhaft stehen
    const uhr = setTimeout(() => onZielVerbraucht?.(), 4000);
    return () => clearTimeout(uhr);
  }, [zielBerichtId, berichte.length]);

  function formularOeffnen(bericht) {
    setFehler(null);
    if (bericht) {
      setBearbeiteId(bericht.id);
      setForm({ titel: bericht.titel, inhalt: bericht.inhalt, mannschaftId: bericht.mannschaft_id ?? "" });
    } else {
      setBearbeiteId(null);
      // Vorbelegt mit der eigenen Mannschaft — der häufigste Fall
      setForm({ titel: "", inhalt: "", mannschaftId: profil.mannschaft_id ?? "" });
    }
    setFormOffen(true);
  }

  async function speichern() {
    setFehler(null);
    if (!form.titel.trim() || !form.inhalt.trim()) return setFehler("Bitte Überschrift und Text ausfüllen.");
    // Anders als bei Neuigkeiten Pflicht: Die Berichte werden nach Mannschaft sortiert
    if (!form.mannschaftId) return setFehler("Bitte die Mannschaft auswählen, um die es im Bericht geht.");

    setSpeichernLadend(true);
    const werte = {
      titel: form.titel.trim(),
      inhalt: form.inhalt.trim(),
      mannschaft_id: form.mannschaftId,
    };
    const ergebnis = bearbeiteId
      ? await supabase.from("news").update({ ...werte, aktualisiert_am: new Date().toISOString() }).eq("id", bearbeiteId)
      : await supabase.from("news").insert({ ...werte, autor_id: profil.id, art: "spielbericht" }).select("id").single();
    const { error } = ergebnis;
    setSpeichernLadend(false);
    if (error) return setFehler(error.message);

    if (!bearbeiteId && ergebnis.data?.id) {
      supabase.functions.invoke("notify-beitrag", { body: { beitragId: ergebnis.data.id } }); // bewusst nicht awaited
    }
    setFormOffen(false);
    setBearbeiteId(null);
    laden();
  }

  async function loeschen(id) {
    if (loeschenBestaetigung !== id) return setLoeschenBestaetigung(id);
    const { error } = await supabase.from("news").delete().eq("id", id);
    setLoeschenBestaetigung(null);
    if (error) return setFehler(error.message);
    laden();
  }

  const sichtbare = filter === "alle" ? berichte : berichte.filter((b) => b.mannschaft_id === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {[{ id: "alle", name: "Alle" }, ...mannschaften].map((m) => {
          const aktiv = filter === m.id;
          // Zahlen wären hier missverständlich — stattdessen wirken Mannschaften
          // ohne Bericht gedämpft, bleiben aber anwählbar.
          const hatBerichte = m.id === "alle"
            ? berichte.length > 0
            : berichte.some((b) => b.mannschaft_id === m.id);
          return (
            <button
              key={m.id}
              onClick={() => setFilter(m.id)}
              className="px-4 py-2 rounded-full text-sm font-semibold border"
              style={aktiv
                ? { background: COLORS.orange, color: "#fff", borderColor: COLORS.orange }
                : { background: "#fff", color: hatBerichte ? COLORS.anthracite : "#B0B0AC" }}
            >
              {m.name}
            </button>
          );
        })}
        {darfSchreiben && (
          <button
            onClick={() => vonVereinsseiteHolen()}
            disabled={aktualisiertLadend}
            className="ml-auto text-xs px-3 py-2 rounded-md text-white font-semibold"
            style={{ background: COLORS.orange, opacity: aktualisiertLadend ? 0.6 : 1 }}
          >
            {aktualisiertLadend ? "Lädt…" : "Jetzt aktualisieren"}
          </button>
        )}
      </div>

      <p className="text-xs text-gray-500">
        Spielberichte werden auf der Vereinsseite veröffentlicht und erscheinen hier automatisch.{" "}
        <a href="https://www.ttv97-kamenz.de/spielberichte-1-mannschaft/" target="_blank" rel="noreferrer" className="underline" style={{ color: COLORS.petrol }}>
          Zur Vereinsseite
        </a>
      </p>
      {fehler && !formOffen && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
      <AbrufStatus status={status} />

      {formOffen && (
        <div className="bg-white rounded-lg border p-4">
          <label className="block text-xs text-gray-500 mb-1">Überschrift</label>
          <input
            value={form.titel}
            onChange={(e) => setForm({ ...form, titel: e.target.value })}
            placeholder="z. B. TTV 97 Kamenz 2 – SG Großnaundorf 3  9:6"
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
          />
          <label className="block text-xs text-gray-500 mb-1">Mannschaft</label>
          <select
            value={form.mannschaftId}
            onChange={(e) => setForm({ ...form, mannschaftId: e.target.value })}
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
          >
            <option value="">Bitte auswählen</option>
            {mannschaften.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <label className="block text-xs text-gray-500 mb-1">Bericht</label>
          <textarea
            value={form.inhalt}
            onChange={(e) => setForm({ ...form, inhalt: e.target.value })}
            rows={12}
            className="w-full border rounded-md px-3 py-2 text-sm mb-3"
          />
          {fehler && <p className="text-xs mb-2" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
          <div className="flex gap-2">
            <button
              onClick={speichern}
              disabled={speichernLadend}
              className="px-4 py-2 rounded-md text-white text-sm font-semibold"
              style={{ background: COLORS.orange, opacity: speichernLadend ? 0.6 : 1 }}
            >
              {speichernLadend ? "Speichere…" : bearbeiteId ? "Änderungen speichern" : "Veröffentlichen"}
            </button>
            <button onClick={() => { setFormOffen(false); setBearbeiteId(null); setFehler(null); }} className="px-4 py-2 rounded-md text-sm border">
              Abbrechen
            </button>
          </div>
        </div>
      )}

      {ladend ? (
        <Leerzustand text="Lade Spielberichte…" />
      ) : sichtbare.length === 0 ? (
        <Leerzustand text="Für diese Auswahl gibt es noch keine Spielberichte." />
      ) : (
        sichtbare.map((b) => {
          const autor = autoren[b.autor_id];
          const team = mannschaften.find((m) => m.id === b.mannschaft_id);
          const hervorgehoben = b.id === zielBerichtId;
          return (
            <div
              key={b.id}
              id={`bericht-${b.id}`}
              className="bg-white rounded-lg border p-5"
              style={hervorgehoben ? { borderColor: COLORS.orange, borderWidth: 2 } : {}}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold" style={{ color: COLORS.anthracite, fontFamily: "Oswald, sans-serif" }}>{b.titel}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-gray-400">
                    <span>{new Date(b.erstellt_am).toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" })}</span>
                    {autor && <span>· {autor.vorname} {autor.nachname}</span>}
                    {b.quelle_url && <span>· von der Vereinsseite</span>}
                    {team && (
                      <span className="px-1.5 py-0.5 rounded-full" style={{ background: "#E4F2EE", color: COLORS.petrol }}>
                        {team.name}
                      </span>
                    )}
                    {b.aktualisiert_am && <span>· bearbeitet</span>}
                  </div>
                </div>
                {darfSchreiben && !b.quelle_url && (
                  <div className="flex items-center gap-2 shrink-0">
                    {loeschenBestaetigung === b.id ? (
                      <>
                        <span className="text-xs text-gray-500">Löschen?</span>
                        <button onClick={() => loeschen(b.id)} className="text-xs px-2 py-1 rounded-md text-white" style={{ background: COLORS.orangeDeep }}>Ja</button>
                        <button onClick={() => setLoeschenBestaetigung(null)} className="text-xs px-2 py-1 rounded-md border">Nein</button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => loeschen(b.id)} style={{ color: COLORS.orangeDeep }} title="Alten, in der App geschriebenen Bericht löschen"><Trash2 size={14} /></button>
                      </>
                    )}
                  </div>
                )}
              </div>
              <p className="text-sm text-gray-600 mt-3 whitespace-pre-wrap leading-relaxed">
                <TextMitLinks text={b.inhalt} />
              </p>
              {b.quelle_url && (
                <a href={b.quelle_url} target="_blank" rel="noreferrer" className="inline-block mt-3 text-xs font-semibold underline" style={{ color: COLORS.petrol }}>
                  Auf der Vereinsseite lesen
                </a>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

/* Kurzer Hinweis auf dem Dashboard — nur Überschrift und Mannschaft, der Text
   selbst steht unter "Spielberichte". */
function NeueSpielberichte({ profil, onOeffnen, onSchreiben }) {
  const [berichte, setBerichte] = useState([]);
  const [mannschaften, setMannschaften] = useState([]);

  useEffect(() => {
    (async () => {
      const [{ data: daten }, { data: teams }] = await Promise.all([
        supabase.from("news").select("id, titel, mannschaft_id, erstellt_am")
          .eq("art", "spielbericht").order("erstellt_am", { ascending: false }).limit(3),
        supabase.from("mannschaften").select("id, name, hierarchie_stufe"),
      ]);
      setBerichte(daten ?? []);
      setMannschaften(sortiereMannschaften(teams));
    })();
  }, []);

  // Ohne Berichte gibt es hier nichts zu zeigen
  if (berichte.length === 0) return null;

  return (
    <div className="bg-white rounded-lg border p-5">
      <div className="flex items-start justify-between gap-3">
        <SectionLabel icon={FileText}>Neue Spielberichte</SectionLabel>
      </div>

      <div className="mt-3 space-y-2">
        {berichte.map((b) => {
          const team = mannschaften.find((m) => m.id === b.mannschaft_id);
          return (
            <button
              key={b.id}
              onClick={() => onOeffnen(b.id)}
              className="w-full text-left flex items-start justify-between gap-3 py-2 border-b last:border-b-0 hover:bg-gray-50 rounded-md px-1"
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold truncate" style={{ color: COLORS.anthracite }}>{b.titel}</span>
                <span className="block text-[11px] text-gray-400 mt-0.5">
                  {new Date(b.erstellt_am).toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" })}
                  {team ? ` · ${team.name}` : ""}
                </span>
              </span>
              <ChevronRight size={16} className="shrink-0 mt-1 text-gray-300" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Gegneranalyse ----------
   Vergleicht die eigene Mannschaft mit dem jeweiligen Gegner anhand der LPZ aus
   der Verbandsmeldung. Ausgewertet wird paarkreuzweise, weil sich daran die
   Aufstellung orientiert: Wo sind wir stärker, wo müssen wir Punkte holen?
   Grundlage sind die gemeldeten Spieler — wer am Spieltag tatsächlich aufläuft,
   steht damit noch nicht fest. */

function lpzZahl(wert) {
  const n = Number(String(wert ?? "").replace(/[^\d]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function paarkreuzWerte(spielerListe) {
  // Paarkreuze: 1/2, 3/4, 5/6 — so wird im Punktspiel gespielt
  const werte = spielerListe.map((sp) => lpzZahl(sp.lpz)).filter((w) => w !== null);
  const paare = [];
  for (let i = 0; i < werte.length; i += 2) {
    const teil = werte.slice(i, i + 2);
    if (teil.length === 0) continue;
    paare.push({
      nr: paare.length + 1,
      schnitt: Math.round(teil.reduce((a, b) => a + b, 0) / teil.length),
      anzahl: teil.length,
    });
  }
  return paare;
}

// Die Einzelspiele aus den Spielbögen des Verbands in das Format der Liga-Partien bringen und mit den bereits
// vorhandenen Partien zusammenführen. Eine Partie, die in beiden Quellen steht, zählt nur einmal; zwei
// gleiche Partien (z. B. Hin- und Rückspiel mit demselben Ausgang) bleiben zwei.
function partienMitBoegen(vorhanden, boegen) {
  const schluessel = (heim, gast, spielerHeim, spielerGast, sieger) =>
    [heim, gast, spielerHeim, spielerGast, sieger].map((t) => nameNormalisieren(t)).join("|");
  const bekannt = new Map();
  for (const p of vorhanden) {
    if (p.art !== "einzel") continue;
    const k = schluessel(p.heim_mannschaft, p.gast_mannschaft, p.spieler_heim, p.spieler_gast, p.sieger);
    bekannt.set(k, (bekannt.get(k) ?? 0) + 1);
  }
  const ausBoegen = [];
  const gezaehlt = new Map();
  for (const b of boegen) {
    for (const x of Array.isArray(b.daten?.p) ? b.daten.p : []) {
      if (x[0] !== "E" || x[8] == null || x[9] == null || x[8] === x[9]) continue;
      const sieger = x[8] > x[9] ? "heim" : "gast";
      const k = schluessel(b.heim, b.gast, x[3], x[4], sieger);
      gezaehlt.set(k, (gezaehlt.get(k) ?? 0) + 1);
      if (gezaehlt.get(k) <= (bekannt.get(k) ?? 0)) continue; // steht schon in den vorhandenen Partien
      ausBoegen.push({
        art: "einzel", heim_mannschaft: b.heim, gast_mannschaft: b.gast,
        spieler_heim: x[3], spieler_gast: x[4], sieger, spielzeit: b.spielzeit, bericht_url: `bogen:${b.id}`,
      });
    }
  }
  return [...vorhanden, ...ausBoegen];
}

function Analyse({ saison, profil }) {
  const [ladend, setLadend] = useState(true);
  const [aktualisiertLadend, setAktualisiertLadend] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [spiele, setSpiele] = useState([]);
  const [eigene, setEigene] = useState([]);
  const [gegnerAlle, setGegnerAlle] = useState([]);
  const [gewaehltesSpiel, setGewaehltesSpiel] = useState(null);
  const [benoetigt, setBenoetigt] = useState(4);
  const [stand, setStand] = useState(null);
  const [einsaetze, setEinsaetze] = useState([]);
  const [partien, setPartien] = useState([]); // jede Einzel- und Doppelpartie der Liga
  const [eigenerTeamName, setEigenerTeamName] = useState(null); // Name beim Verband, für den Abgleich der Partien
  const [status, setStatus] = useState(null);
  const [adressen, setAdressen] = useState([]); // Hallen, Spieltage und Ansprechpartner aus den Adresslisten des Verbands
  const [teamSpieler, setTeamSpieler] = useState([]); // Spielerwerte aller Mannschaften der Staffel (XML-Schnittstelle)

  async function laden() {
    setLadend(true);
    const [{ data: spieleDaten }, { data: info }, { data: mannschaft }, { data: gegnerDaten }, { data: einsatzDaten }] = await Promise.all([
      supabase.from("verbands_spiele").select("*").eq("saison_id", saison.id).order("datum"),
      supabase.from("mannschaft_info").select("spieler").eq("saison_id", saison.id).maybeSingle(),
      supabase.from("mannschaften").select("benoetigte_spieler, verband_name").eq("id", saison.mannschaft_id).maybeSingle(),
      supabase.from("gegner_spieler").select("*").eq("saison_id", saison.id).order("position"),
      supabase.from("gegner_einsaetze").select("*").eq("saison_id", saison.id),
    ]);
    setEinsaetze(einsatzDaten ?? []);
    setSpiele(nachTermin(spieleDaten));
    setEigene(info?.spieler ?? []);
    setBenoetigt(mannschaft?.benoetigte_spieler ?? 4);
    setEigenerTeamName(mannschaft?.verband_name ?? null);
    setGegnerAlle(gegnerDaten ?? []);
    setStand((gegnerDaten ?? [])[0]?.aktualisiert_am ?? null);

    const [{ data: partienDaten }, { data: bogenDaten }, { data: adressDaten }, { data: spielerDaten }] = await Promise.all([
      supabase.from("liga_partien").select("*").eq("saison_id", saison.id),
      supabase.from("spielboegen").select("id, spielzeit, heim, gast, daten"),
      supabase.from("verband_adressen").select("*"),
      supabase.from("team_spieler").select("*").eq("saison_id", saison.id),
    ]);
    setPartien(partienMitBoegen(partienDaten ?? [], bogenDaten ?? []));
    setAdressen(adressDaten ?? []);
    setTeamSpieler(spielerDaten ?? []);

    setLadend(false);
  }

  useEffect(() => { if (saison) laden(); }, [saison?.id]);

  async function aktualisieren() {
    setFehler(null);
    setAktualisiertLadend(true);
    setStatus(null);
    const { data, error } = await supabase.functions.invoke("fetch-teamspieler", { body: { saisonId: saison.id } });
    setAktualisiertLadend(false);
    if (error || data?.error) return setFehler(await echteFehlermeldung(error, data));
    const ergebnis = abrufStatus({ quelle: "xml" });
    const hinweise = [];
    if ((data?.fehlendeIds ?? []).length > 0) hinweise.push(`Noch ohne Team-ID: ${data.fehlendeIds.join(", ")} — Eintragen unter Tabelle.`);
    for (const m of data?.mannschaften ?? []) if (m.status !== "ok") hinweise.push(`${m.team}: ${m.status}`);
    setStatus({ ...ergebnis, text: `${ergebnis.text} · ${data?.anzahl ?? 0} Mannschaft(en)`, hinweise, ersatz: false });
    laden();
  }

  /* ---------- Bilanzen aus den Partien ----------
     Grundlage sind die Spielberichte der Staffel. Namen kommen dort als
     "Nachname, Vorname", eigene Spieler stehen in der App als getrennte Felder —
     deshalb wird über beide Schreibweisen verglichen. */
  function nameGleich(a, b) {
    const x = nameNormalisieren(a);
    const y = nameNormalisieren(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const gedreht = x.split(" ").reverse().join(" ");
    return gedreht === y;
  }

  // Alle Einzelpartien zwischen uns und dem Gegner
  function partienGegen(gegnerName) {
    return partien.filter((p) => {
      if (p.art !== "einzel") return false;
      const unsHeim = mannschaftPasst(p.heim_mannschaft, eigenerTeamName);
      const unsGast = mannschaftPasst(p.gast_mannschaft, eigenerTeamName);
      const gegnerHeim = mannschaftPasst(p.heim_mannschaft, gegnerName);
      const gegnerGast = mannschaftPasst(p.gast_mannschaft, gegnerName);
      return (unsHeim && gegnerGast) || (unsGast && gegnerHeim);
    });
  }

  function bilanzGegen(gegnerName) {
    const eigene = partienGegen(gegnerName);
    let siege = 0;
    for (const p of eigene) {
      const unsHeim = mannschaftPasst(p.heim_mannschaft, eigenerTeamName);
      if ((unsHeim && p.sieger === "heim") || (!unsHeim && p.sieger === "gast")) siege++;
    }
    const begegnungen = new Set(eigene.map((p) => p.bericht_url)).size;

    // Nach Spielzeit aufschlüsseln, damit erkennbar ist, was aktuell ist und
    // was aus früheren Jahren stammt
    const nachSpielzeit = {};
    for (const p of eigene) {
      const zeit = p.spielzeit ?? "ohne Angabe";
      if (!nachSpielzeit[zeit]) nachSpielzeit[zeit] = { siege: 0, niederlagen: 0 };
      const unsHeim = mannschaftPasst(p.heim_mannschaft, eigenerTeamName);
      const gewonnen = (unsHeim && p.sieger === "heim") || (!unsHeim && p.sieger === "gast");
      nachSpielzeit[zeit][gewonnen ? "siege" : "niederlagen"]++;
    }

    return {
      partien: eigene.length,
      siege,
      niederlagen: eigene.length - siege,
      begegnungen,
      spielzeiten: Object.entries(nachSpielzeit).sort((a, b) => b[0].localeCompare(a[0])),
    };
  }

  /* Bilanz eines einzelnen Spielers gegen einen einzelnen Gegner — über alle
     Mannschaften hinweg, denn in unteren Mannschaften wechseln die Leute. */
  function direktvergleich(eigenerName, gegnerSpieler) {
    const treffer = partien.filter(
      (p) =>
        p.art === "einzel" &&
        ((nameGleich(p.spieler_heim, eigenerName) && nameGleich(p.spieler_gast, gegnerSpieler)) ||
          (nameGleich(p.spieler_gast, eigenerName) && nameGleich(p.spieler_heim, gegnerSpieler)))
    );
    let siege = 0;
    for (const p of treffer) {
      const wirHeim = nameGleich(p.spieler_heim, eigenerName);
      if ((wirHeim && p.sieger === "heim") || (!wirHeim && p.sieger === "gast")) siege++;
    }
    const spielzeiten = [...new Set(treffer.map((p) => p.spielzeit).filter(Boolean))];
    return { spiele: treffer.length, siege, niederlagen: treffer.length - siege, spielzeiten };
  }

  // Wie oft war jemand dabei, und auf welcher Position meistens?
  function einsatzBild(gegnerName) {
    // Bevorzugt die Werte aus der XML-Schnittstelle: Einsätze je Spieler in dieser Saison
    const xml = teamSpieler.filter((t) => mannschaftPasst(t.mannschaft, gegnerName) && (t.einsaetze ?? 0) > 0);
    if (xml.length > 0) {
      const liste = xml
        .map((t) => ({
          name: t.name,
          einsaetze: t.einsaetze,
          schnittPosition: /^\d+$/.test(String(t.position ?? "")) ? Number(t.position) : null,
        }))
        .sort((a, b) => b.einsaetze - a.einsaetze || (a.schnittPosition ?? 9) - (b.schnittPosition ?? 9));
      return { berichte: Math.max(...xml.map((t) => t.einsaetze)), liste };
    }
    const passend = einsaetze.filter(
      (e) => mannschaftPasst(e.mannschaft, gegnerName)
    );
    const berichte = new Set(passend.map((e) => e.bericht_url)).size;
    const nachSpieler = {};
    passend.forEach((e) => {
      const schluessel = nameNormalisieren(e.name);
      if (!nachSpieler[schluessel]) nachSpieler[schluessel] = { name: e.name, einsaetze: 0, positionen: [] };
      nachSpieler[schluessel].einsaetze += 1;
      if (e.position) nachSpieler[schluessel].positionen.push(e.position);
    });
    const liste = Object.values(nachSpieler).map((s) => ({
      ...s,
      schnittPosition: s.positionen.length
        ? Math.round((s.positionen.reduce((a, b) => a + b, 0) / s.positionen.length) * 10) / 10
        : null,
    }));
    liste.sort((a, b) => b.einsaetze - a.einsaetze || (a.schnittPosition ?? 9) - (b.schnittPosition ?? 9));
    return { berichte, liste };
  }

  // Ein Spiel bleibt in der Auswahl, bis das Ergebnis eingetragen ist. Sonst
  // verschwindet es mitten am Spieltag aus der Analyse, obwohl es gerade läuft.
  const heuteSchluessel = tagesSchluessel(new Date());
  const kommende = spiele.filter((s) => {
    const termin = effektivesSpielDatum(s);
    if (!termin || spielGesperrt(s)) return false;
    if (s.ergebnis) return false; // gespielt und ausgewertet
    const tag = tagesSchluessel(termin);
    return tag >= heuteSchluessel; // heute zählt noch dazu, unabhängig von der Uhrzeit
  });
  const zielSpiel = kommende.find((s) => s.id === gewaehltesSpiel) ?? kommende[0] ?? null;
  const gegnerName = zielSpiel ? (zielSpiel.ist_heimspiel ? zielSpiel.gastteam : zielSpiel.heimteam) : null;

  // Gegnerkader zum ausgewählten Spiel — Namensvergleich tolerant, die
  // Schreibweisen im Spielplan und in der Mannschaftsliste weichen leicht ab
  const gegnerKader = gegnerName ? gegnerAlle.filter((g) => mannschaftPasst(g.mannschaft, gegnerName)) : [];
  // Halle, Spieltag und Ansprechpartner des Gegners aus der jüngsten Adressliste des Verbands
  const adresse = gegnerName
    ? adressen
        .filter((a) => mannschaftPasst(a.team, gegnerName))
        .sort((a, b) => String(b.spielzeit).localeCompare(String(a.spielzeit)))[0] ?? null
    : null;

  const eigeneWerte = eigene.map((sp) => lpzZahl(sp.lpz)).filter(Boolean);
  const gegnerWerte = gegnerKader.map((sp) => lpzZahl(sp.lpz)).filter(Boolean);
  const eigenSchnitt = eigeneWerte.length ? Math.round(eigeneWerte.reduce((a, b) => a + b, 0) / eigeneWerte.length) : null;
  const gegnerSchnitt = gegnerWerte.length ? Math.round(gegnerWerte.reduce((a, b) => a + b, 0) / gegnerWerte.length) : null;

  // Verglichen wird über die Sollstärke, sonst verzerren unterschiedlich große Kader
  const eigenSumme = eigeneWerte.slice(0, benoetigt).reduce((a, b) => a + b, 0);
  const gegnerSumme = gegnerWerte.slice(0, benoetigt).reduce((a, b) => a + b, 0);
  const unterschied = eigenSumme && gegnerSumme ? eigenSumme - gegnerSumme : null;

  const eigenePaare = paarkreuzWerte(eigene);
  const gegnerPaare = paarkreuzWerte(gegnerKader);

  if (ladend) return <Leerzustand text="Lade Gegnerdaten…" />;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-lg border p-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-3">
          <SectionLabel icon={TrendingUp}>Gegneranalyse</SectionLabel>
          <span className="flex flex-wrap gap-2">
            {darfMannschaftVerwalten(profil, saison.mannschaft_id) && (
            <button
              onClick={aktualisieren}
              disabled={aktualisiertLadend}
              className="text-xs px-3 py-1.5 rounded-md text-white font-semibold flex-1 sm:flex-none whitespace-nowrap"
              style={{ background: COLORS.orange, opacity: aktualisiertLadend ? 0.6 : 1 }}
            >
              {aktualisiertLadend ? "Lädt…" : "Gegnerdaten holen"}
            </button>
            )}
          </span>
        </div>

        {fehler && <p className="text-xs mb-3" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}
        <div className="mb-3"><AbrufStatus status={status} /></div>
        {stand && (
          <p className="text-[11px] text-gray-400 mb-3">
            Gegnerdaten vom {new Date(stand).toLocaleString("de-DE")}
          </p>
        )}

        {kommende.length === 0 ? (
          <p className="text-sm text-gray-400">Keine anstehenden Spiele.</p>
        ) : (
          <>
            <label className="block text-xs text-gray-500 mb-1">Spiel</label>
            <select
              value={zielSpiel?.id ?? ""}
              onChange={(e) => setGewaehltesSpiel(e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm mb-3"
            >
              {kommende.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatDatum(effektivesSpielDatum(s))} · {s.ist_heimspiel ? "Heim" : "Auswärts"} gegen {s.ist_heimspiel ? s.gastteam : s.heimteam}
                </option>
              ))}
            </select>

            {adresse && (
              <div className="p-3 rounded-md text-xs mb-3 space-y-0.5" style={{ background: COLORS.paper, color: "#555" }}>
                <p className="font-semibold" style={{ color: COLORS.anthracite }}>Spielort und Spieltag {gegnerName}</p>
                <p>
                  {[adresse.halle, adresse.strasse, adresse.plz_ort].filter(Boolean).join(", ")}
                  {adresse.zusatz ? ` (${adresse.zusatz})` : ""}
                </p>
                {adresse.spieltag && <p>Spieltag: {adresse.spieltag}</p>}
                {adresse.mannschaftsfuehrer && (
                  <p>Mannschaftsführer: {adresse.mannschaftsfuehrer}{adresse.vertretung ? ` · Vertretung: ${adresse.vertretung}` : ""}</p>
                )}
                <p className="text-[11px] text-gray-400">Adressliste des Verbands, {adresse.stand || adresse.spielzeit}</p>
              </div>
            )}

            {gegnerKader.length === 0 ? (
              <div className="p-3 rounded-md text-sm" style={{ background: "#FFF1D6", color: "#8A6100" }}>
                Für <strong>{gegnerName}</strong> liegen noch keine Spielerdaten vor. Die Werte kommen aus der
                XML-Schnittstelle von TischtennisLive und brauchen die Team-ID der Mannschaft: unter „Tabelle" die
                Team-IDs der Gegner eintragen, danach hier oben auf „Gegnerdaten holen" tippen.
              </div>
            ) : (
              <>
                <div
                  className="p-3 rounded-md text-sm mb-3"
                  style={unterschied > 0 ? { background: "#DDF0EA", color: COLORS.petrol } : { background: "#FBE2DA", color: COLORS.orangeDeep }}
                >
                  {unterschied === null ? (
                    "Für den Vergleich fehlen LPZ-Werte."
                  ) : unterschied === 0 ? (
                    <>Beide Mannschaften sind auf dem Papier <strong>gleich stark</strong>.</>
                  ) : (
                    <>
                      Auf dem Papier seid ihr <strong>{Math.abs(unterschied)} LPZ-Punkte {unterschied > 0 ? "stärker" : "schwächer"}</strong>
                      {" "}(Summe der besten {benoetigt} Spieler). Schnitt: ihr {eigenSchnitt}, {gegnerName} {gegnerSchnitt}.
                    </>
                  )}
                </div>

                <p className="text-xs text-gray-500 mb-2">Vergleich nach Paarkreuzen</p>
                <div className="space-y-2 mb-4">
                  {eigenePaare.map((p, i) => {
                    const g = gegnerPaare[i];
                    const diff = g ? p.schnitt - g.schnitt : null;
                    return (
                      <div key={i} className="flex flex-wrap items-center justify-between gap-2 text-sm p-2 rounded-md border">
                        <span className="text-xs text-gray-500 shrink-0">
                          Paarkreuz {p.nr}<span className="block text-[10px]">Position {p.nr * 2 - 1}/{p.nr * 2}</span>
                        </span>
                        <span className="text-center whitespace-nowrap">
                          <span className="font-semibold">{p.schnitt}</span>
                          <span className="text-gray-400 mx-2">gegen</span>
                          <span className="font-semibold">{g ? g.schnitt : "–"}</span>
                        </span>
                        <span
                          className="text-xs px-2 py-1 rounded-md font-semibold shrink-0 ml-auto"
                          style={diff === null ? { background: "#F1F1EF", color: "#999" }
                            : diff > 20 ? { background: "#DDF0EA", color: COLORS.petrol }
                            : diff < -20 ? { background: "#FBE2DA", color: COLORS.orangeDeep }
                            : { background: "#FFF1D6", color: "#8A6100" }}
                        >
                          {diff === null ? "?" : diff > 20 ? "Vorteil" : diff < -20 ? "Nachteil" : "ausgeglichen"}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {(() => {
                  const bild = einsatzBild(gegnerName);
                  if (bild.berichte === 0) {
                    return (
                      <div className="p-3 rounded-md text-xs mb-4" style={{ background: COLORS.paper, color: "#777" }}>
                        Noch keine Einsatzhistorie — in dieser Liga wurde bisher nicht gespielt. Nach den ersten
                        Spieltagen steht hier, wer beim Gegner tatsächlich antritt und auf welcher Position.
                      </div>
                    );
                  }
                  const vermutlich = bild.liste.slice(0, benoetigt);
                  return (
                    <>
                      <p className="text-xs text-gray-500 mb-2">
                        Einsätze bisher ({bild.berichte} {bild.berichte === 1 ? "Begegnung" : "Begegnungen"})
                      </p>
                      <div className="divide-y border rounded-md mb-2">
                        {bild.liste.map((sp, i) => (
                          <div key={i} className="flex items-center justify-between px-3 py-2 text-sm">
                            <span className="flex-1 truncate">
                              {sp.name}
                              {vermutlich.includes(sp) && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full ml-2" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
                                  häufig dabei
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-gray-400 shrink-0 text-right">
                              {sp.einsaetze}× dabei
                              {sp.schnittPosition && <span className="block">meist Position {sp.schnittPosition}</span>}
                            </span>
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] text-gray-400 mb-4">
                        Vermutliche Aufstellung: {vermutlich.map((s) => nameGedreht(s.name)).join(", ")} — abgeleitet
                        aus der Häufigkeit der Einsätze, ohne Gewähr.
                      </p>
                    </>
                  );
                })()}

                {(() => {
                  // Bewusst immer sichtbar, auch ohne Daten — sonst wirkt es, als
                  // fehle die Auswertung, obwohl es schlicht nichts zu zeigen gibt.
                  const bilanz = eigenerTeamName ? bilanzGegen(gegnerName) : null;
                  return (
                    <div className="mb-4 p-3 rounded-md" style={{ background: COLORS.paper }}>
                      <p className="text-xs text-gray-500 mb-1">Bisher gegen {gegnerName}</p>
                      {!eigenerTeamName ? (
                        <p className="text-xs text-gray-500">
                          Für die eigene Mannschaft ist kein Verbandsname hinterlegt — ohne den lassen sich die
                          Partien nicht zuordnen. Nachtragen unter Mannschaften.
                        </p>
                      ) : partien.length === 0 ? (
                        <p className="text-xs text-gray-500">
                          Noch keine Spielberichte vorhanden. Unter „Ergebnisse“ lassen sich die Spielberichte (PDF) hochladen.
                        </p>
                      ) : bilanz.partien === 0 ? (
                        <p className="text-xs text-gray-500">
                          In dieser Saison noch nicht gegeneinander gespielt.
                        </p>
                      ) : (
                        <>
                          <p className="text-sm" style={{ color: COLORS.anthracite }}>
                            <strong>{bilanz.siege}:{bilanz.niederlagen}</strong> Einzel aus{" "}
                            {bilanz.begegnungen === 1 ? "1 Begegnung" : `${bilanz.begegnungen} Begegnungen`}
                          </p>
                          {bilanz.spielzeiten.length > 1 && (
                            <p className="text-[11px] text-gray-400 mt-1">
                              {bilanz.spielzeiten.map(([zeit, z]) => `${zeit}: ${z.siege}:${z.niederlagen}`).join(" · ")}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  );
                })()}

                {(() => {
                  // Paarungsvergleich: jeder unserer Spieler gegen jeden des Gegners.
                  // Nur zeigen, wenn es überhaupt Begegnungen oder LPZ-Werte gibt.
                  if (!eigenerTeamName || eigene.length === 0 || gegnerKader.length === 0) return null;

                  const zeilen = [];
                  for (const unser of eigene) {
                    for (const gegner of gegnerKader) {
                      const vergleich = direktvergleich(unser.name, gegner.name);
                      const a = lpzZahl(unser.lpz);
                      const b = lpzZahl(gegner.lpz);
                      if (vergleich.spiele === 0) continue; // ohne Begegnung keine Zeile
                      zeilen.push({ unser, gegner, vergleich, diff: a && b ? a - b : null });
                    }
                  }
                  if (zeilen.length === 0) return null;
                  zeilen.sort((x, y) => y.vergleich.spiele - x.vergleich.spiele);

                  return (
                    <div className="mb-4">
                      <p className="text-xs text-gray-500 mb-2">Direktvergleiche</p>
                      <div className="divide-y border rounded-md">
                        {zeilen.map((z, i) => (
                          <div key={i} className="flex items-center gap-2 px-3 py-2 text-sm">
                            <span className="flex-1 min-w-0 truncate">{z.unser.name}</span>
                            <span className="text-gray-300 text-xs">gegen</span>
                            <span className="flex-1 min-w-0 truncate text-gray-600">{z.gegner.name}</span>
                            <span className="shrink-0 font-semibold tabular-nums">
                              {z.vergleich.siege}:{z.vergleich.niederlagen}
                            </span>
                            {z.diff != null && (
                              <span className="shrink-0 text-xs text-gray-400 w-14 text-right">
                                {z.diff > 0 ? "+" : ""}{z.diff} LPZ
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] text-gray-400 mt-2">
                        Bei ein oder zwei Begegnungen sagt eine Bilanz wenig — der LPZ-Abstand ist der
                        verlässlichere Hinweis. Aussagekräftig wird der Direktvergleich erst ab etwa fünf Spielen.
                      </p>
                    </div>
                  );
                })()}

                <p className="text-xs text-gray-500 mb-2">Gemeldeter Kader {gegnerName}</p>
                <div className="divide-y border rounded-md">
                  {gegnerKader.map((g, i) => (
                    <div key={i} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="text-gray-400 w-6">{g.position}.</span>
                      <span className="flex-1 truncate">{g.name}</span>
                      <span className="text-xs text-gray-400">{g.lpz ? `LPZ ${g.lpz}` : "ohne LPZ"}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>

      <p className="text-xs text-gray-400">
        Grundlage sind die beim Verband gemeldeten Spieler mit ihren LPZ-Werten. Wer am Spieltag tatsächlich
        antritt, kann davon abweichen — gerade untere Mannschaften spielen oft mit Ersatz. Die Einschätzung
        ersetzt also keine Aufstellung nach Gefühl und Erfahrung.
      </p>
    </div>
  );
}

/* ---------- Spielaufstellung ----------
   Reihenfolge nach der offiziellen Mannschaftsmeldung des Verbands (WO H 2.2):
   Wer fehlt, dessen Platz rücken die anderen auf. Aushilfen aus unteren
   Mannschaften spielen auf den hinteren Plätzen.
   Doppel: Doppel 1 ist frei wählbar, Doppel 2 und 3 müssen nach Wertigkeit
   folgen — Wertigkeit ist die Summe der beiden Einzelplätze. */

// Antworten speichern den Index der gewählten Option, nicht deren Text.
// Bei Aushilfe-Umfragen ist Option 0 immer "Ja, ich kann aushelfen".
function istZusage(antwort, umfrage) {
  const gewaehlt = antwort?.ausgewaehlte_optionen ?? [];
  const optionen = umfrage?.optionen ?? [];
  return gewaehlt.some((wert) => {
    if (typeof wert === "number") {
      return String(optionen[wert] ?? "").toLowerCase().startsWith("ja");
    }
    // Ältere Einträge könnten den Text enthalten — beides abfangen
    return String(wert).toLowerCase().startsWith("ja");
  });
}

/* Der Verband liefert "Nachname, Vorname". In einer Aufzählung mehrerer Spieler
   wird daraus schnell Kraut und Rüben, weil die Kommas doppelt belegt sind.
   Deshalb dort umdrehen: "Torsten Kluge, Thomas Marschner, …" */
function nameGedreht(text) {
  const roh = String(text ?? "").trim();
  const komma = roh.indexOf(",");
  if (komma === -1) return roh;
  const nachname = roh.slice(0, komma).trim();
  const vorname = roh.slice(komma + 1).trim();
  return vorname ? `${vorname} ${nachname}` : nachname;
}

function nameNormalisieren(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* Mannschaftsnamen kommen von zwei Seiten des Verbandsportals und weichen
   deutlich ab: im Spielplan "TV GW Bühlau", in der Mannschaftsliste
   "TV Grün-Weiß Bühlau, 1. Erwachsene". Ein Präfixvergleich scheitert daran.
   Verglichen wird deshalb über Mannschaftsnummer plus einen gemeinsamen
   Ortsnamen. */
const TEAM_FUELLWOERTER = new Set([
  "erwachsene", "mannschaft", "herren", "damen", "jugend", "senioren", "vorrunde", "rueckrunde",
]);

function teamMerkmale(text) {
  // Zusätze wie ", 1. Erwachsene" gehören nicht zum Namen. Die Zahl darin ist aber die
  // Mannschaftsnummer: "SV Laußnitz, 4. Erwachsene" ist die 4. Mannschaft.
  const norm = nameNormalisieren(text);
  const zusatzMuster = /\b(\d+)\s+(?:erwachsene|mannschaft|herren|damen|jugend|senioren)\b.*$/;
  const ausZusatz = norm.match(zusatzMuster);
  const ohneZusatz = norm.replace(zusatzMuster, "");
  const teile = ohneZusatz.split(" ").filter(Boolean);

  const zahlen = teile.filter((t) => /^\d+$/.test(t));
  // Sonst ist die letzte Zahl die Mannschaftsnummer; Gründungsjahre wie "1890" oder "97"
  // stehen weiter vorn und werden hier bewusst nicht als Nummer gewertet.
  const letzte = zahlen[zahlen.length - 1];
  const zusatzNummer = ausZusatz ? Number(ausZusatz[1]) : 0;
  const nummer = zusatzNummer >= 1 && zusatzNummer <= 12
    ? zusatzNummer
    : letzte && Number(letzte) <= 12 ? Number(letzte) : 1;

  const kern = teile.filter((t) => t.length >= 4 && !/^\d+$/.test(t) && !TEAM_FUELLWOERTER.has(t));
  // Vereinskürzel wie sv, sg, tv, ttv, tus — nötig, um Vereine am selben Ort
  // auseinanderzuhalten ("SV Lokomotive Kamenz 2" vs. "TTV 97 Kamenz 2").
  const kuerzel = teile.filter((t) => t.length >= 2 && t.length <= 3 && !/^\d+$/.test(t));
  return { nummer, kern, kuerzel };
}

function mannschaftPasst(a, b) {
  const x = teamMerkmale(a);
  const y = teamMerkmale(b);
  if (x.nummer !== y.nummer) return false;
  if (x.kern.length === 0 || y.kern.length === 0) return false;

  // Führen beide Namen ein Vereinskürzel, muss mindestens eines übereinstimmen
  if (x.kuerzel.length > 0 && y.kuerzel.length > 0 && !x.kuerzel.some((t) => y.kuerzel.includes(t))) {
    return false;
  }
  // Ein gemeinsamer Ortsname genügt; Abkürzungen wie "Gersd." treffen über den
  // Präfixvergleich auf "Gersdorf".
  return x.kern.some((t) => y.kern.some((u) => t.startsWith(u) || u.startsWith(t)));
}

// Findet die offizielle Position eines Spielers in der Verbandsmeldung
function offiziellePosition(person, meldung) {
  if (!person || !Array.isArray(meldung)) return null;
  const voll = nameNormalisieren(`${person.vorname} ${person.nachname}`);
  const gedreht = nameNormalisieren(`${person.nachname} ${person.vorname}`);
  const treffer = meldung.find((m) => {
    const n = nameNormalisieren(m.name);
    return n === voll || n === gedreht || (n.includes(nameNormalisieren(person.nachname)) && n.includes(nameNormalisieren(person.vorname)));
  });
  return treffer ? { position: Number(treffer.position), lpz: treffer.lpz ?? null } : null;
}

function wertigkeit(doppel, positionen) {
  return doppel.reduce((summe, id) => summe + (positionen.findIndex((p) => p.spieler_id === id) + 1), 0);
}

/* Spielreihenfolge im 6er-Paarkreuz, wie auf dem amtlichen Spielbericht:
   drei Doppel, dann die Einzel über Kreuz, dann direkt gegenüber, zuletzt das
   Entscheidungsdoppel D1 gegen D1. */
const REIHENFOLGE_SECHSER = [
  ["D1", "D2"], ["D2", "D1"], ["D3", "D3"],
  ["E1", "E2"], ["E2", "E1"], ["E3", "E4"], ["E4", "E3"], ["E5", "E6"], ["E6", "E5"],
  ["E1", "E1"], ["E2", "E2"], ["E3", "E3"], ["E4", "E4"], ["E5", "E5"], ["E6", "E6"],
  ["D1", "D1"],
];

// Spielreihenfolge im 4er-Paarkreuz (System Werner Scheffler), wie im Vordruck
const REIHENFOLGE_VIERER = [
  ["D1", "D1"], ["D2", "D2"],
  ["E1", "E2"], ["E2", "E1"], ["E3", "E4"], ["E4", "E3"],
  ["E1", "E1"], ["E2", "E2"], ["E3", "E3"], ["E4", "E4"],
  ["E3", "E1"], ["E1", "E3"], ["E2", "E4"], ["E4", "E2"],
];

/* ---------- Aufstellungsbogen als PDF ----------
   iOS führt window.print() in der als App abgelegten Ansicht nicht (mehr) aus, und ein
   zusätzliches Fenster hat dort keine Zurück-Taste. Deshalb wird der Bogen hier als echte
   PDF-Datei erzeugt — ohne zusätzliche Bibliothek — und über das Teilen-Menü übergeben.
   Dort stehen "Drucken" und "In Dateien sichern" zur Wahl.
   Schrift: Helvetica (in jedem PDF-Betrachter vorhanden), Kodierung WinAnsi. Die Tabellen
   enthalten die Zeichenbreiten in 1/1000 der Schriftgröße für die Codes 32 bis 255. */

const PDF_BREITEN_NORMAL = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 761,
  556, 0, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
  0, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 0, 500, 667,
  278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
  400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
  667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
  722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
  556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];
const PDF_BREITEN_FETT = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 761,
  556, 0, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
  0, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 0, 500, 667,
  278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333,
  400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611,
  722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
  722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
  556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278,
  611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
];

// Zeichen außerhalb von Latin-1, die WinAnsi trotzdem kennt
const PDF_SONDERZEICHEN = {
  "€": 128, "‚": 130, "„": 132, "…": 133, "‘": 145, "’": 146, "“": 147, "”": 148,
  "•": 149, "–": 150, "—": 151, "™": 153,
};

const PDF_PT = 72 / 25.4; // Punkt je Millimeter

function pdfCode(zeichen) {
  const c = zeichen.charCodeAt(0);
  if (c >= 32 && c <= 126) return c;
  if (c >= 160 && c <= 255) return c;
  return PDF_SONDERZEICHEN[zeichen] ?? 63; // 63 = "?"
}

// Breite eines Textes in Punkt
function pdfBreite(text, fett, groesse) {
  const tabelle = fett ? PDF_BREITEN_FETT : PDF_BREITEN_NORMAL;
  let summe = 0;
  for (const zeichen of String(text ?? "")) summe += tabelle[pdfCode(zeichen) - 32] ?? 556;
  return (summe * groesse) / 1000;
}

// Text in Zeilen umbrechen; sehr lange Wörter werden hart getrennt
function pdfUmbrechen(text, fett, groesse, maxBreitePt) {
  const zeilen = [];
  for (const absatz of String(text ?? "").split("\n")) {
    let aktuell = "";
    for (const wort of absatz.split(" ")) {
      const probe = aktuell ? `${aktuell} ${wort}` : wort;
      if (pdfBreite(probe, fett, groesse) <= maxBreitePt) {
        aktuell = probe;
        continue;
      }
      if (aktuell) {
        zeilen.push(aktuell);
        aktuell = "";
      }
      let rest = wort;
      while (rest.length > 1 && pdfBreite(rest, fett, groesse) > maxBreitePt) {
        let n = rest.length - 1;
        while (n > 1 && pdfBreite(rest.slice(0, n), fett, groesse) > maxBreitePt) n--;
        zeilen.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      aktuell = rest;
    }
    zeilen.push(aktuell);
  }
  return zeilen;
}

// Text als PDF-Zeichenkette: auf WinAnsi abbilden und Klammern maskieren
function pdfZeichenkette(text) {
  let aus = "";
  for (const zeichen of String(text ?? "")) {
    const c = String.fromCharCode(pdfCode(zeichen));
    aus += c === "\\" || c === "(" || c === ")" ? `\\${c}` : c;
  }
  return `(${aus})`;
}

// Einfache Zeichenfläche (DIN A4 hochkant), Maße in Millimetern von oben links
function pdfSeite() {
  const hoehePt = 841.89;
  const ops = [];
  const n = (zahl) => String(Math.round(zahl * 100) / 100);
  const X = (mm) => n(mm * PDF_PT);
  const Y = (mm) => n(hoehePt - mm * PDF_PT);

  return {
    ops,
    rechteck(x, y, w, h, { fuell = null, rahmen = true } = {}) {
      if (fuell !== null) ops.push(`${fuell} g ${X(x)} ${Y(y + h)} ${n(w * PDF_PT)} ${n(h * PDF_PT)} re f`);
      if (rahmen) ops.push(`0 G 0.5 w ${X(x)} ${Y(y + h)} ${n(w * PDF_PT)} ${n(h * PDF_PT)} re S`);
    },
    // ausrichtung: "l" = ab x, "c" = um x zentriert, "r" = rechts bei x endend
    text(x, grundlinie, text, { fett = false, groesse = 9, ausrichtung = "l", grau = 0 } = {}) {
      const breiteMm = pdfBreite(text, fett, groesse) / PDF_PT;
      const start = ausrichtung === "c" ? x - breiteMm / 2 : ausrichtung === "r" ? x - breiteMm : x;
      ops.push(`${grau} g BT /${fett ? "F2" : "F1"} ${groesse} Tf 1 0 0 1 ${X(start)} ${Y(grundlinie)} Tm ${pdfZeichenkette(text)} Tj ET`);
    },
  };
}

// Setzt aus dem Seiteninhalt eine vollständige PDF-Datei zusammen
function pdfDatei(inhalt, titel) {
  const teile = [];
  let laenge = 0;
  const offsets = [];
  const schreibe = (s) => {
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255;
    teile.push(b);
    laenge += b.length;
  };
  const objekt = (nr, text) => {
    offsets[nr] = laenge;
    schreibe(`${nr} 0 obj\n${text}\nendobj\n`);
  };

  schreibe("%PDF-1.4\n");
  objekt(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objekt(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  objekt(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>");
  objekt(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objekt(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  offsets[6] = laenge;
  schreibe(`6 0 obj\n<< /Length ${inhalt.length} >>\nstream\n`);
  schreibe(inhalt);
  schreibe("\nendstream\nendobj\n");
  objekt(7, `<< /Title ${pdfZeichenkette(titel)} /Producer (TTV 97 Kamenz App) >>`);

  const xrefPos = laenge;
  let xref = "xref\n0 8\n0000000000 65535 f \n";
  for (let nr = 1; nr <= 7; nr++) xref += `${String(offsets[nr]).padStart(10, "0")} 00000 n \n`;
  schreibe(xref);
  schreibe(`trailer\n<< /Size 8 /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  const gesamt = new Uint8Array(laenge);
  let pos = 0;
  for (const b of teile) {
    gesamt.set(b, pos);
    pos += b.length;
  }
  return gesamt;
}

// Zeichnet den Aufstellungsbogen — gleicher Aufbau wie die gedruckte Fassung
function aufstellungPdfErzeugen({ spiel, mannschaftName, reihenfolge, doppel, person }) {
  const termin = effektivesSpielDatum(spiel);
  const gegner = spiel.ist_heimspiel ? spiel.gastteam : spiel.heimteam;
  const heim = spiel.ist_heimspiel ? mannschaftName : gegner;
  const gast = spiel.ist_heimspiel ? gegner : mannschaftName;
  const istHeim = Boolean(spiel.ist_heimspiel);

  const name = (id) => {
    const p = person(id);
    return p ? `${p.nachname}, ${p.vorname}` : "";
  };
  const passnr = (id) => String(person(id)?.passnummer ?? "");

  const plaetze = reihenfolge.length === 6 ? 6 : 4;
  const eng = plaetze === 6;
  const spielfolge =
    reihenfolge.length === 6 ? REIHENFOLGE_SECHSER : reihenfolge.length === 4 ? REIHENFOLGE_VIERER : null;

  const werSpielt = (code) => {
    if (code.startsWith("D")) {
      const d = doppel.find((x) => `D${x.nr}` === code);
      return d ? d.spieler.map((id) => person(id)?.nachname ?? "").filter(Boolean).join("/") : "";
    }
    return name(reihenfolge[Number(code.slice(1)) - 1]?.spieler_id);
  };

  // ---- Maße (Millimeter) ----
  const R = 8; // Seitenrand
  const B = 194; // Breite des Bogens
  const LUECKE = 2;
  const PAD_H = 1.2;
  const PAD_V = 0.9;

  const infoFs = eng ? 8.2 : 9;
  const infoZeilen = [
    ["Verband", "Kreisfachverband Bautzen"],
    ["Spielklasse", spiel.spielklasse ?? ""],
    ["Spielnummer", spiel.spielnummer ?? ""],
    ["Datum", formatDatum(termin)],
    ["Spielstart", uhrzeit(termin) ?? ""],
    ["Spielende", ""],
    ["Austragungsort", istHeim ? "Kamenz" : ""],
    ["Spielsystem", plaetze === 6 ? "6er Paarkreuz" : "4er Werner Scheffler"],
    ["VMM check", "Ja  |  Nein"],
    ["Einh. Trikot A", "Ja  |  Nein"],
    ["Einh. Trikot B", "Ja  |  Nein"],
    ["Zählgeräte", "Ja  |  Nein"],
    ["Banden", "Ja  |  Nein"],
  ];
  // Beschriftungsspalte so breit, dass auch "Austragungsort" in einer Zeile steht
  const infoLabel = Math.ceil(
    Math.max(...infoZeilen.map(([label]) => pdfBreite(label, true, infoFs))) / PDF_PT + 2 * PAD_H + 0.5
  );
  const infoWert = 29;
  const RB = infoLabel + infoWert; // Breite der Infotabelle rechts
  const LB = B - LUECKE - RB; // Breite der Spielertabelle links
  const NR = 7, PS = 15;
  const NAME = (LB - 2 * (NR + PS)) / 2;

  const fs = eng ? 8.8 : 9.8; // Schriftgröße im Fließtext (Punkt)
  const fsKopf = eng ? 7.6 : 8.4;
  const fsTeam = eng ? 9.8 : 10.8;
  const zeilenH = (groesse) => (groesse * 1.15) / PDF_PT; // Höhe einer Textzeile in mm

  // Zeilenhöhen vor dem Zeichnen festlegen, damit alles auf eine Seite passt
  const H = {
    titel: 8, team: 6.4, kopf: 5.2,
    einzel: eng ? 6.0 : 7.4,
    doppel: eng ? 9.0 : 11.0,
    ersatzKopf: 5.2, ersatz: eng ? 6.0 : 7.4,
    planKopf: 5.2, plan: eng ? 7.0 : 8.4,
    signKopf: 5.2, sign: eng ? 13 : 15,
    luecke: 2.5, fussnote: 9,
  };
  const planZeilen = spielfolge ? spielfolge.length : 0;
  const linksH = H.titel + H.team + H.kopf + plaetze * H.einzel + (plaetze / 2) * H.doppel + H.luecke + H.ersatzKopf + 3 * H.ersatz;
  const gesamt = linksH + H.luecke + H.planKopf + planZeilen * H.plan + H.luecke + H.signKopf + 2 * H.sign + H.fussnote;
  const verfuegbar = 297 - 2 * R;
  // Nur leicht strecken oder bei Bedarf stauchen — die Schrift bleibt unverändert
  const s = Math.min(1.06, verfuegbar / gesamt);

  const seite = pdfSeite();
  const GRAU_KOPF = 0.93, GRAU_SEITE = 0.87, GRAU_LABEL = 0.957;

  // Eine Tabellenzelle: Fläche, Rahmen und Text (umgebrochen, kleiner gestellt, wenn nötig)
  function zelle(x, y, w, h, text, o = {}) {
    const { fett = false, groesse = fs, ausrichtung = "l", fuell = null, vertikal = "mitte", grau = 0 } = o;
    seite.rechteck(x, y, w, h, { fuell });
    if (text === "" || text === null || text === undefined) return;
    const innen = (w - 2 * PAD_H) * PDF_PT;
    const zeilen = pdfUmbrechen(text, fett, groesse, innen);
    const zh = zeilenH(groesse);
    const block = zeilen.length * zh;
    const oben = vertikal === "unten" ? y + h - PAD_V - block : vertikal === "oben" ? y + PAD_V : y + (h - block) / 2;
    const tx = ausrichtung === "c" ? x + w / 2 : ausrichtung === "r" ? x + w - PAD_H : x + PAD_H;
    zeilen.forEach((zeile, i) => {
      seite.text(tx, oben + i * zh + (0.8 * groesse) / PDF_PT, zeile, { fett, groesse, ausrichtung, grau });
    });
  }

  // Passt ein Text nicht in die Zelle, die Schrift verkleinern statt umzubrechen
  function einzeiligePassend(text, breiteMm, fett, groesse) {
    let g = groesse;
    while (g > 6 && pdfBreite(text, fett, g) > (breiteMm - 2 * PAD_H) * PDF_PT) g -= 0.4;
    return g;
  }

  // ---- Titel ----
  seite.text(R, R + 5.6, "PUNKTMANNSCHAFTSSPIEL", { fett: true, groesse: 14 });

  // ---- Spielertabelle (links) ----
  let y = R + H.titel;
  const a0 = R, a1 = a0 + NR, a2 = a1 + NAME;
  const b0 = a2 + PS, b1 = b0 + NR, b2 = b1 + NAME;
  const teamH = H.team * s;

  zelle(a0, y, NR, teamH, "A", { fett: true, groesse: fsTeam, ausrichtung: "c", fuell: GRAU_SEITE });
  zelle(a1, y, NAME + PS, teamH, heim, {
    fett: true, ausrichtung: "c", fuell: GRAU_KOPF,
    groesse: einzeiligePassend(heim, NAME + PS, true, fsTeam),
  });
  zelle(b0, y, NR, teamH, "B", { fett: true, groesse: fsTeam, ausrichtung: "c", fuell: GRAU_SEITE });
  zelle(b1, y, NAME + PS, teamH, gast, {
    fett: true, ausrichtung: "c", fuell: GRAU_KOPF,
    groesse: einzeiligePassend(gast, NAME + PS, true, fsTeam),
  });
  y += teamH;

  const kopfH = H.kopf * s;
  [a0, b0].forEach((x0) => {
    zelle(x0, y, NR, kopfH, "Nr", { fett: true, groesse: fsKopf, ausrichtung: "c", fuell: GRAU_KOPF });
    zelle(x0 + NR, y, NAME, kopfH, "Name, Vorname", { fett: true, groesse: fsKopf, fuell: GRAU_KOPF });
    zelle(x0 + NR + NAME, y, PS, kopfH, "Passnr.", { fett: true, groesse: fsKopf, ausrichtung: "r", fuell: GRAU_KOPF });
  });
  y += kopfH;

  // Eine Zeile mit Nummer, Name(n) und Passnummer(n) für beide Seiten
  function spielerZeile(nummer, h, eigenName, eigenPass, vertikal) {
    // Der längste Name bestimmt die Schriftgröße, damit nichts in die nächste Spalte ragt
    const nameGroesse = Math.min(fs, ...String(eigenName).split("\n").map((z) => einzeiligePassend(z, NAME, false, fs)));
    [[a0, istHeim], [b0, !istHeim]].forEach(([x0, eigeneSeite]) => {
      zelle(x0, y, NR, h, nummer, { fett: true, ausrichtung: "c", vertikal });
      zelle(x0 + NR, y, NAME, h, eigeneSeite ? eigenName : "", { vertikal, groesse: nameGroesse });
      zelle(x0 + NR + NAME, y, PS, h, eigeneSeite ? eigenPass : "", { ausrichtung: "r", vertikal });
    });
    y += h;
  }

  for (let i = 0; i < plaetze; i++) {
    const eintrag = reihenfolge[i];
    spielerZeile(String(i + 1), H.einzel * s, eintrag ? name(eintrag.spieler_id) : "", eintrag ? passnr(eintrag.spieler_id) : "", "mitte");
  }
  for (let i = 0; i < plaetze / 2; i++) {
    const d = doppel.find((x) => x.nr === i + 1);
    const namen = d ? d.spieler.map(name).filter(Boolean).join("\n") : "";
    const nummern = d ? d.spieler.map(passnr).filter(Boolean).join("\n") : "";
    spielerZeile(`D${i + 1}`, H.doppel * s, namen, nummern, "oben");
  }

  // ---- Ersatzspieler ----
  y += H.luecke;
  const halb = LB / 2;
  zelle(R, y, halb, H.ersatzKopf * s, "Ersatzspieler / Liga / Position", { fett: true, groesse: fsKopf, fuell: GRAU_KOPF });
  zelle(R + halb, y, halb, H.ersatzKopf * s, "Ersatzspieler / Liga / Position", { fett: true, groesse: fsKopf, fuell: GRAU_KOPF });
  y += H.ersatzKopf * s;
  for (let i = 0; i < 3; i++) {
    zelle(R, y, halb, H.ersatz * s, "");
    zelle(R + halb, y, halb, H.ersatz * s, "");
    y += H.ersatz * s;
  }
  const linksEnde = y;

  // ---- Infotabelle (rechts, oben bündig mit dem Titel) ----
  const infoX = R + LB + LUECKE;
  let yi = R;
  infoZeilen.forEach(([label, wert]) => {
    const zeilenWert = pdfUmbrechen(wert, false, infoFs, (infoWert - 2 * PAD_H) * PDF_PT).length;
    const zeilenLabel = pdfUmbrechen(label, true, infoFs, (infoLabel - 2 * PAD_H) * PDF_PT).length;
    const h = Math.max((eng ? 5.6 : 6.2) * s, Math.max(zeilenWert, zeilenLabel) * zeilenH(infoFs) + 2 * PAD_V);
    zelle(infoX, yi, infoLabel, h, label, { fett: true, groesse: infoFs, fuell: GRAU_LABEL });
    zelle(infoX + infoLabel, yi, infoWert, h, wert, { groesse: infoFs });
    yi += h;
  });

  y = Math.max(linksEnde, yi) + H.luecke;

  // ---- Spielfolge ----
  if (spielfolge) {
    const sp = [8, 38, 8, 38, 13, 13, 13, 13, 13, 11, 13, 13]; // Spaltenbreiten
    const kopf = ["Nr", "Mannschaft A", "Nr", "Mannschaft B", "1.", "2.", "3.", "4.", "5.", "AK", "Satz", "Pkt."];
    let x = R;
    kopf.forEach((text, i) => {
      zelle(x, y, sp[i], H.planKopf * s, text, { fett: true, groesse: fsKopf, fuell: GRAU_KOPF, ausrichtung: i === 1 || i === 3 ? "l" : "c" });
      x += sp[i];
    });
    y += H.planKopf * s;

    spielfolge.forEach(([a, b]) => {
      const eigen = werSpielt(istHeim ? a : b);
      const h = H.plan * s;
      x = R;
      const inhalte = [a, istHeim ? eigen : "", b, istHeim ? "" : eigen, "", "", "", "", "", "", ":", ":"];
      inhalte.forEach((text, i) => {
        zelle(x, y, sp[i], h, text, {
          fett: i === 0 || i === 2,
          ausrichtung: i === 1 || i === 3 ? "l" : "c",
          groesse: i === 1 || i === 3 ? einzeiligePassend(text, sp[i], false, fs) : fs,
        });
        x += sp[i];
      });
      y += h;
    });
  }

  // ---- Unterschriften und Endstand ----
  y += H.luecke;
  const summeB = 26;
  const summeX = R + B - summeB;
  const signB = summeX - LUECKE - R;
  const signSpalte = signB / 3;
  const signH = H.signKopf * s + 2 * H.sign * s;
  ["Gastgeber", "Gast", "Oberschiedsrichter"].forEach((text, i) => {
    zelle(R + i * signSpalte, y, signSpalte, H.signKopf * s, text, { fett: true, groesse: fsKopf, fuell: GRAU_KOPF });
  });
  ["Unterschrift", "Druckschrift"].forEach((text, zeile) => {
    for (let i = 0; i < 3; i++) {
      zelle(R + i * signSpalte, y + H.signKopf * s + zeile * H.sign * s, signSpalte, H.sign * s, text, {
        groesse: 6.8, vertikal: "unten", grau: 0.2,
      });
    }
  });
  ["Satz", "Punkt"].forEach((text, zeile) => {
    zelle(summeX, y + (zeile * signH) / 2, summeB / 2, signH / 2, text, { fett: true, groesse: fsKopf, fuell: GRAU_LABEL });
    zelle(summeX + summeB / 2, y + (zeile * signH) / 2, summeB / 2, signH / 2, "");
  });
  y += signH;

  // ---- Fußnote ----
  const hinweis =
    "Erstellt mit der Mannschafts-App des TTV 97 Kamenz e.V. — Aufstellungshilfe, kein amtlicher Spielbericht. " +
    "Unterschriften und Ergebnisse bitte am Spieltag ergänzen.";
  pdfUmbrechen(hinweis, false, 6.8, B * PDF_PT).forEach((zeile, i) => {
    seite.text(R, y + 3.4 + i * zeilenH(6.8), zeile, { groesse: 6.8, grau: 0.2 });
  });

  return pdfDatei(seite.ops.join("\n"), dateiname({ termin, heim, gast }));
}

// Erzeugt einen druckbaren Aufstellungsbogen und öffnet den Druckdialog.
// Über "Als PDF sichern" landet er in den Dateien — ohne zusätzliche Bibliothek.
function aufstellungDrucken({ spiel, mannschaftName, reihenfolge, doppel, person }) {
  const termin = effektivesSpielDatum(spiel);
  const gegner = spiel.ist_heimspiel ? spiel.gastteam : spiel.heimteam;
  const heim = spiel.ist_heimspiel ? mannschaftName : gegner;
  const gast = spiel.ist_heimspiel ? gegner : mannschaftName;

  const name = (id) => {
    const p = person(id);
    return p ? `${p.nachname}, ${p.vorname}` : "";
  };
  const passnr = (id) => person(id)?.passnummer ?? "";

  // Aufstellungsblock: eigene Mannschaft mit Namen, Gegner als Leerfelder zum
  // Eintragen am Spieltag — wie im amtlichen Vordruck.
  const plaetze = reihenfolge.length === 6 ? 6 : 4;
  const einzelZeilen = Array.from({ length: plaetze }, (_, i) => {
    const eintrag = reihenfolge[i];
    const eigen = eintrag ? name(eintrag.spieler_id) : "";
    const nr = eintrag ? passnr(eintrag.spieler_id) : "";
    return `<tr>
      <td class="nr">${i + 1}</td><td class="nm">${spiel.ist_heimspiel ? eigen : ""}</td><td class="ps">${spiel.ist_heimspiel ? nr : ""}</td>
      <td class="nr">${i + 1}</td><td class="nm">${spiel.ist_heimspiel ? "" : eigen}</td><td class="ps">${spiel.ist_heimspiel ? "" : nr}</td>
    </tr>`;
  }).join("");

  const doppelPlaetze = plaetze === 6 ? 3 : 2;
  const doppelZeilen = Array.from({ length: doppelPlaetze }, (_, i) => {
    const d = doppel.find((x) => x.nr === i + 1);
    const namen = d ? d.spieler.map(name).filter(Boolean).join("<br>") : "";
    const nummern = d ? d.spieler.map(passnr).filter(Boolean).join("<br>") : "";
    return `<tr>
      <td class="nr">D${i + 1}</td><td class="nm">${spiel.ist_heimspiel ? namen : ""}</td><td class="ps">${spiel.ist_heimspiel ? nummern : ""}</td>
      <td class="nr">D${i + 1}</td><td class="nm">${spiel.ist_heimspiel ? "" : namen}</td><td class="ps">${spiel.ist_heimspiel ? "" : nummern}</td>
    </tr>`;
  }).join("");

  // Drei Ersatzspieler-Zeilen je Seite, wie im Vordruck
  const ersatzZeilen = Array.from({ length: 3 }, () =>
    `<tr><td class="nm">&nbsp;</td><td class="nm">&nbsp;</td></tr>`
  ).join("");

  const spielfolge =
    reihenfolge.length === 6 ? REIHENFOLGE_SECHSER : reihenfolge.length === 4 ? REIHENFOLGE_VIERER : null;

  // Im Einzel steht der volle Name, im Doppel nur die Nachnamen — genau wie im Vordruck
  const werSpielt = (code) => {
    if (code.startsWith("D")) {
      const d = doppel.find((x) => `D${x.nr}` === code);
      return d ? d.spieler.map((id) => person(id)?.nachname ?? "").filter(Boolean).join("/") : "";
    }
    const index = Number(code.slice(1)) - 1;
    return name(reihenfolge[index]?.spieler_id);
  };

  const planZeilen = spielfolge
    ? spielfolge.map(([a, b]) => {
        const eigen = werSpielt(spiel.ist_heimspiel ? a : b);
        return `<tr>
          <td class="nr">${a}</td><td class="nm">${spiel.ist_heimspiel ? eigen : ""}</td>
          <td class="nr">${b}</td><td class="nm">${spiel.ist_heimspiel ? "" : eigen}</td>
          <td class="sz"></td><td class="sz"></td><td class="sz"></td><td class="sz"></td><td class="sz"></td>
          <td class="ak"></td><td class="er">:</td><td class="er">:</td>
        </tr>`;
      }).join("")
    : "";

  // Enger setzen, sobald sechs Spieler aufgestellt sind — sonst passt das
  // Sechser-Paarkreuz mit 16 Begegnungen nicht mehr auf eine Seite.
  const eng = plaetze === 6;

  const inhalt = `<style>
  /* Hintergründe und Linien auch beim Drucken behalten — ohne diese Angabe
     lassen Browser graue Flächen gern weg. */
  #druckbereich, #druckbereich * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  #druckbereich { font-family: Helvetica, Arial, sans-serif; color: #000; font-size: ${eng ? "7.4pt" : "8.6pt"}; background: #fff; line-height: 1.15; }
  #druckbereich table { width: 100%; border-collapse: collapse; }
  /* 0,4pt sind unter einem halben Pixel und verschwinden beim Skalieren */
  #druckbereich td, #druckbereich th { border: 1px solid #000; padding: ${eng ? "0.4mm 0.8mm" : "0.8mm 1.2mm"}; vertical-align: top; }
  #druckbereich th { background: #eee; font-size: ${eng ? "6.6pt" : "7.6pt"}; font-weight: bold; text-align: left; }
  #druckbereich .kopf { display: flex; gap: 2mm; align-items: flex-start; }
  #druckbereich .kopf > .links { flex: 1 1 auto; min-width: 0; }
  #druckbereich .kopf > .rechts { flex: 0 0 ${eng ? "46mm" : "50mm"}; }
  #druckbereich h1 { font-size: ${eng ? "11pt" : "13pt"}; letter-spacing: .4px; margin: 0 0 1.5mm; }
  #druckbereich .team { font-weight: bold; font-size: ${eng ? "8.4pt" : "9.6pt"}; text-align: center; background: #eee; }
  #druckbereich .seite { width: 5mm; text-align: center; font-weight: bold; background: #ddd; }
  #druckbereich .nr { width: 7mm; text-align: center; font-weight: bold; }
  #druckbereich .ps { width: 15mm; text-align: right; }
  #druckbereich .nm { height: ${eng ? "3.6mm" : "4.4mm"}; }
  #druckbereich .sz { width: 8mm; }
  #druckbereich .ak { width: 7mm; }
  #druckbereich .er { width: 9mm; text-align: center; }
  #druckbereich .info .b { font-weight: bold; background: #f4f4f4; width: 21mm; }
  #druckbereich .abstand { height: 1.5mm; }
  #druckbereich .klein { font-size: 6.5pt; color: #333; margin-top: 1.2mm; }
  #druckbereich .sign td { height: ${eng ? "9mm" : "12mm"}; vertical-align: bottom; font-size: 6.8pt; color: #333; }
  /* Endstand rechts neben den Unterschriften, wie im Vordruck */
  #druckbereich .fuss { display: flex; gap: 2mm; align-items: flex-start; }
  #druckbereich .fuss > .sign { flex: 1 1 auto; }
  /* Rechte Spalte exakt so breit wie Satz + Pkt. der Ergebnistabelle darüber,
     damit die Endsummen unter den passenden Spalten stehen. */
  #druckbereich .summe { flex: 0 0 32mm; width: 32mm; }
  #druckbereich .summe td { height: ${eng ? "6mm" : "7mm"}; }
  #druckbereich .summe .b { font-weight: bold; background: #f4f4f4; width: 14mm; }
  #druckbereich .summe .wert { width: 18mm; }
</style>

<div class="kopf">
  <div class="links">
    <h1>PUNKTMANNSCHAFTSSPIEL</h1>
    <table>
      <tr>
        <td class="seite">A</td><td class="team" colspan="2">${heim}</td>
        <td class="seite">B</td><td class="team" colspan="2">${gast}</td>
      </tr>
      <tr>
        <th class="nr">Nr</th><th>Name, Vorname</th><th class="ps">Passnr.</th>
        <th class="nr">Nr</th><th>Name, Vorname</th><th class="ps">Passnr.</th>
      </tr>
      ${einzelZeilen}
      ${doppelZeilen}
    </table>

    <div class="abstand"></div>

    <table>
      <tr>
        <th>Ersatzspieler / Liga / Position</th>
        <th>Ersatzspieler / Liga / Position</th>
      </tr>
      ${ersatzZeilen}
    </table>
  </div>

  <div class="rechts">
    <table class="info">
      <tr><td class="b">Verband</td><td>Kreisfachverband Bautzen</td></tr>
      <tr><td class="b">Spielklasse</td><td>${spiel.spielklasse ?? ""}</td></tr>
      <tr><td class="b">Spielnummer</td><td>${spiel.spielnummer ?? ""}</td></tr>
      <tr><td class="b">Datum</td><td>${formatDatum(termin)}</td></tr>
      <tr><td class="b">Spielstart</td><td>${uhrzeit(termin) ?? ""}</td></tr>
      <tr><td class="b">Spielende</td><td></td></tr>
      <tr><td class="b">Austragungsort</td><td>${spiel.ist_heimspiel ? "Kamenz" : ""}</td></tr>
      <tr><td class="b">Spielsystem</td><td>${plaetze === 6 ? "6er Paarkreuz" : "4er Werner Scheffler"}</td></tr>
      <tr><td class="b">VMM check</td><td>Ja&nbsp;|&nbsp;Nein</td></tr>
      <tr><td class="b">Einh. Trikot A</td><td>Ja&nbsp;|&nbsp;Nein</td></tr>
      <tr><td class="b">Einh. Trikot B</td><td>Ja&nbsp;|&nbsp;Nein</td></tr>
      <tr><td class="b">Zählgeräte</td><td>Ja&nbsp;|&nbsp;Nein</td></tr>
      <tr><td class="b">Banden</td><td>Ja&nbsp;|&nbsp;Nein</td></tr>
    </table>
  </div>
</div>

<div class="abstand"></div>

${planZeilen ? `<table>
  <tr>
    <th class="nr">Nr</th><th>Mannschaft A</th>
    <th class="nr">Nr</th><th>Mannschaft B</th>
    <th class="sz">1.</th><th class="sz">2.</th><th class="sz">3.</th><th class="sz">4.</th><th class="sz">5.</th>
    <th class="ak">AK</th><th class="er">Satz</th><th class="er">Pkt.</th>
  </tr>
  ${planZeilen}
</table>` : `<p class="klein">Für ${reihenfolge.length} Spieler ist keine Spielfolge hinterlegt &mdash; bitte den amtlichen Vordruck verwenden.</p>`}

<div class="abstand"></div>

<div class="fuss">
  <table class="sign">
    <tr><th>Gastgeber</th><th>Gast</th><th>Oberschiedsrichter</th></tr>
    <tr><td>Unterschrift</td><td>Unterschrift</td><td>Unterschrift</td></tr>
    <tr><td>Druckschrift</td><td>Druckschrift</td><td>Druckschrift</td></tr>
  </table>

  <table class="summe">
    <tr><td class="b">Satz</td><td class="wert"></td></tr>
    <tr><td class="b">Punkt</td><td class="wert"></td></tr>
  </table>
</div>

<p class="klein">
  Erstellt mit der Mannschafts-App des TTV 97 Kamenz e.V. &mdash; Aufstellungshilfe, kein amtlicher
  Spielbericht. Unterschriften und Ergebnisse bitte am Spieltag ergänzen.
</p>`;

  // iOS blockiert das Drucken aus einem versteckten Rahmen. Deshalb blenden wir den
  // Bogen kurzzeitig in die Seite selbst ein und verstecken beim Drucken alles andere.
  const alterBereich = document.getElementById("druckbereich");
  if (alterBereich) alterBereich.remove();
  const alterStil = document.getElementById("druckstil");
  if (alterStil) alterStil.remove();

  const stil = document.createElement("style");
  stil.id = "druckstil";
  stil.textContent = `
    #druckbereich { display: none; }
    @media print {
      body > *:not(#druckbereich) { display: none !important; }
      #druckbereich { display: block !important; position: static; }
      /* Ohne diese Angabe werden Rahmen und Flächen beim Drucken weggelassen */
      #druckbereich, #druckbereich * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      #druckbereich td, #druckbereich th { border: 1px solid #000 !important; }
      @page { size: A4 portrait; margin: 8mm; }
    }
  `;
  document.head.appendChild(stil);

  const bereich = document.createElement("div");
  bereich.id = "druckbereich";
  bereich.innerHTML = inhalt;
  document.body.appendChild(bereich);

  // Der Seitentitel wird zum Dateinamen, wenn im Druckdialog "Als PDF sichern"
  // gewählt wird. Deshalb vorher setzen und danach zurücksetzen.
  const alterTitel = document.title;
  document.title = dateiname({ termin, heim, gast });

  // Aufräumen erst, wenn der Druck- bzw. Sichern-Dialog wirklich durch ist.
  // iOS liest den Dateinamen aus dem Seitentitel erst beim Tippen auf "Sichern" —
  // ein Zurücksetzen nach einer Sekunde kam deshalb zu früh.
  let erledigt = false;
  const aufraeumen = () => {
    if (erledigt) return;
    erledigt = true;
    window.removeEventListener("afterprint", aufraeumen);
    window.removeEventListener("focus", aufraeumen);
    clearTimeout(notbremse);
    bereich.remove();
    stil.remove();
    document.title = alterTitel;
  };

  // Falls weder afterprint noch focus feuern: nach zwei Minuten trotzdem aufräumen
  const notbremse = setTimeout(aufraeumen, 120000);
  window.addEventListener("afterprint", aufraeumen);
  // Kommt der Nutzer aus dem Dialog zur Seite zurück, ist der Vorgang beendet
  setTimeout(() => window.addEventListener("focus", aufraeumen), 2000);

  window.print();
}

// Beispiel: 11.09.2026_SG-Wiesa-2_vs_TTV-97-Kamenz-3_Aufstellung
function dateiname({ termin, heim, gast }) {
  const kurz = (text) =>
    String(text ?? "")
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue")
      .replace(/[^A-Za-z0-9]+/g, "-")   // Umlaute und Sonderzeichen raus, sonst
      .replace(/^-+|-+$/g, "");          // scheitert das Sichern auf manchen Geräten

  const datum = termin
    ? new Date(termin).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\./g, ".")
    : "Spiel";

  return `${datum}_${kurz(heim)}_vs_${kurz(gast)}_Aufstellung`;
}

// Handy oder Tablet? Dort wird der Bogen als PDF über das Teilen-Menü übergeben, weil
// window.print() in der als App abgelegten Ansicht nicht zuverlässig funktioniert.
// iPadOS meldet sich als "Macintosh", verrät sich aber durch den Touchscreen.
function istTouchGeraet() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const mobil = /iPhone|iPad|iPod|Android/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return mobil && typeof navigator.canShare === "function" && typeof navigator.share === "function";
}

// Erzeugt die PDF-Datei und öffnet das Teilen-Menü (dort: "Drucken", "In Dateien sichern").
// Muss direkt aus einem Tippen heraus aufgerufen werden, sonst verweigert iOS das Teilen.
async function aufstellungAlsPdfTeilen(daten) {
  const termin = effektivesSpielDatum(daten.spiel);
  const gegner = daten.spiel.ist_heimspiel ? daten.spiel.gastteam : daten.spiel.heimteam;
  const heim = daten.spiel.ist_heimspiel ? daten.mannschaftName : gegner;
  const gast = daten.spiel.ist_heimspiel ? gegner : daten.mannschaftName;
  const titel = dateiname({ termin, heim, gast });

  const bytes = aufstellungPdfErzeugen(daten);
  const datei = new File([bytes], `${titel}.pdf`, { type: "application/pdf" });

  if (navigator.canShare({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei], title: titel });
    } catch (e) {
      if (e?.name === "AbortError") return; // Menü wurde bewusst geschlossen
      throw e;
    }
    return;
  }

  // Kein Teilen möglich: Datei zum Herunterladen anbieten
  const url = URL.createObjectURL(datei);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${titel}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function AufstellungFenster({ spiel, kandidaten, meldung, benoetigt, darfBearbeiten, vorhanden, mannschaftName, onSchliessen, onGespeichert }) {
  const [reihenfolge, setReihenfolge] = useState([]);
  const [doppel, setDoppel] = useState([]);
  const [speichern, setSpeichern] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [gespeichertHinweis, setGespeichertHinweis] = useState(false);

  // Spieler, die inzwischen abgesagt haben, aber noch in der gespeicherten
  // Aufstellung stehen — sie werden beim Öffnen ersetzt und hier benannt.
  const [entfallene, setEntfallene] = useState([]);

  useEffect(() => {
    // Vorschlag: nach offizieller Meldung, Aushilfen ans Ende, sonst nach LPZ
    const sortiert = [...kandidaten].sort((a, b) => {
      if (a.istAushilfe !== b.istAushilfe) return a.istAushilfe ? 1 : -1;
      const pa = a.offiziell?.position ?? 99;
      const pb = b.offiziell?.position ?? 99;
      if (pa !== pb) return pa - pb;
      return (Number(b.offiziell?.lpz) || 0) - (Number(a.offiziell?.lpz) || 0);
    });

    if (vorhanden?.positionen?.length) {
      const verfuegbar = new Set(kandidaten.map((k) => k.id));

      // Wer nicht mehr zur Verfügung steht, fliegt raus. Sonst zeigt die Auswahl
      // leere Einträge und das Doppel lässt sich nicht mehr besetzen.
      const behalten = vorhanden.positionen.filter((p) => verfuegbar.has(p.spieler_id));
      const raus = vorhanden.positionen.filter((p) => !verfuegbar.has(p.spieler_id));

      // Lücken mit den noch nicht gesetzten Spielern auffüllen
      const schonGesetzt = new Set(behalten.map((p) => p.spieler_id));
      const nachruecker = sortiert.filter((k) => !schonGesetzt.has(k.id)).map((k) => ({ spieler_id: k.id }));
      const bereinigt = [...behalten, ...nachruecker].slice(0, benoetigt);

      setReihenfolge(bereinigt);

      if (raus.length === 0) {
        setDoppel(vorhanden.doppel ?? []);
        setEntfallene([]);
      } else {
        // Doppel neu vorschlagen — eine Paarung mit einem fehlenden Spieler
        // wäre ohnehin ungültig.
        setDoppel(standardDoppel(bereinigt));
        setEntfallene(raus.map((p) => p.spieler_id));
      }
      return;
    }

    const gewaehlt = sortiert.slice(0, benoetigt).map((k) => ({ spieler_id: k.id }));
    setReihenfolge(gewaehlt);
    setDoppel(standardDoppel(gewaehlt));
    setEntfallene([]);
  }, [vorhanden, kandidaten.length, benoetigt]);

  function standardDoppel(liste) {
    const paare = [];
    for (let i = 0; i + 1 < liste.length; i += 2) {
      paare.push({ nr: paare.length + 1, spieler: [liste[i].spieler_id, liste[i + 1].spieler_id] });
    }
    return paare;
  }

  function person(id) {
    return kandidaten.find((k) => k.id === id);
  }

  // Fehler beim Erstellen des Bogens sichtbar machen, statt dass "nichts passiert"
  async function bogenDrucken() {
    setFehler(null);
    const daten = { spiel, mannschaftName, reihenfolge, doppel, person };
    try {
      if (istTouchGeraet()) {
        await aufstellungAlsPdfTeilen(daten);
      } else {
        aufstellungDrucken(daten);
      }
    } catch (e) {
      setFehler(`Der Aufstellungsbogen konnte nicht erstellt werden: ${e?.message ?? e}`);
    }
  }

  function tauschen(index, richtung) {
    const ziel = index + richtung;
    if (ziel < 0 || ziel >= reihenfolge.length) return;
    setGespeichertHinweis(false);
    const neu = [...reihenfolge];
    [neu[index], neu[ziel]] = [neu[ziel], neu[index]];
    setReihenfolge(neu);
    setDoppel(standardDoppel(neu));
  }

  function spielerTauschenGegen(index, neueId) {
    setGespeichertHinweis(false);
    const neu = [...reihenfolge];
    // Steht der gewählte Spieler schon auf einer anderen Position, tauschen die
    // beiden die Plätze. Sonst stünde er doppelt in der Aufstellung.
    const bisher = neu.findIndex((r, i) => i !== index && r.spieler_id === neueId);
    if (bisher !== -1) neu[bisher] = { spieler_id: neu[index].spieler_id };
    neu[index] = { spieler_id: neueId };
    setReihenfolge(neu);
    setDoppel(standardDoppel(neu));
  }

  // Setzt einen Spieler auf einen Doppelplatz. Steht er bereits woanders im
  // Doppel, tauschen die beiden Plätze — niemand kann zweimal antreten.
  function doppelBesetzen(doppelIndex, platz, neueId) {
    setGespeichertHinweis(false);
    const vorher = doppel[doppelIndex]?.spieler?.[platz] ?? null;
    let gefundenIn = null;
    let gefundenPlatz = null;
    doppel.forEach((d, di) => {
      d.spieler.forEach((sid, si) => {
        if (sid === neueId && !(di === doppelIndex && si === platz)) {
          gefundenIn = di;
          gefundenPlatz = si;
        }
      });
    });

    // Innerhalb eines Doppels steht immer der vordere Spieler der Einzel-Reihenfolge zuerst
    const rang = (id) => {
      const i = reihenfolge.findIndex((r) => r.spieler_id === id);
      return i === -1 ? 99 : i;
    };
    setDoppel(
      doppel.map((d, di) => ({
        ...d,
        spieler: d.spieler
          .map((sid, si) => {
            if (di === doppelIndex && si === platz) return neueId;
            if (di === gefundenIn && si === gefundenPlatz) return vorher;
            return sid;
          })
          .sort((a, b) => rang(a) - rang(b)),
      }))
    );
  }

  // Prüfungen nach Wettspielordnung — nur Hinweise, nichts wird blockiert
  const hinweise = [];
  reihenfolge.forEach((eintrag, i) => {
    const p = person(eintrag.spieler_id);
    if (!p) return;
    for (let j = 0; j < i; j++) {
      const vorher = person(reihenfolge[j].spieler_id);
      if (!vorher) continue;
      const posP = p.offiziell?.position;
      const posV = vorher.offiziell?.position;
      if (posP && posV && posP < posV && !p.istAushilfe && !vorher.istAushilfe) {
        hinweise.push(`${p.vorname} ${p.nachname} steht laut Mannschaftsmeldung vor ${vorher.vorname} ${vorher.nachname} (Position ${posP} vor ${posV}).`);
      }
    }
  });
  const doppelWerte = doppel.map((d) => wertigkeit(d.spieler, reihenfolge));
  for (let i = 1; i + 1 < doppelWerte.length + 1; i++) {
    if (doppelWerte[i] !== undefined && doppelWerte[i - 1] !== undefined && i >= 1 && doppelWerte[i] < doppelWerte[i - 1] && i >= 1) {
      if (i >= 1) hinweise.push(`Doppel ${i + 1} ist stärker als Doppel ${i} (Wertigkeit ${doppelWerte[i]} vor ${doppelWerte[i - 1]}). Ab Doppel 2 muss die Wertigkeit aufsteigen.`);
    }
  }

  async function fertigstellen() {
    setFehler(null);
    if (reihenfolge.length < benoetigt) return setFehler(`Es müssen ${benoetigt} Spieler aufgestellt werden.`);
    const ids = reihenfolge.map((r) => r.spieler_id);
    if (new Set(ids).size !== ids.length) return setFehler("Ein Spieler steht doppelt in der Aufstellung.");

    setSpeichern(true);
    const { error } = await supabase.from("spiel_aufstellungen").upsert(
      {
        spiel_id: spiel.id,
        positionen: reihenfolge,
        doppel,
        status: "fertig",
        aktualisiert_am: new Date().toISOString(),
      },
      { onConflict: "spiel_id" }
    );
    setSpeichern(false);
    if (error) return setFehler(error.message);

    // Bei einer Änderung soll die E-Mail das auch sagen — sonst wirkt sie wie
    // eine zweite Erstmeldung und wird leicht übersehen.
    supabase.functions.invoke("notify-aufstellung", {
      body: { spielId: spiel.id, istAenderung: Boolean(vorhanden?.positionen?.length) },
    }); // bewusst nicht awaited
    // Fenster bleibt offen: Direkt nach dem Speichern will man den Bogen meist
    // gleich ausdrucken. Die Liste dahinter wird trotzdem aktualisiert.
    setGespeichertHinweis(true);
    onGespeichert?.();
  }

  const gegner = spiel.ist_heimspiel ? spiel.gastteam : spiel.heimteam;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-lg max-h-[92dvh] overflow-y-auto">
        <div className="p-4 border-b sticky top-0 bg-white flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-sm" style={{ color: COLORS.anthracite }}>Spielaufstellung</p>
            <p className="text-xs text-gray-500">
              {spiel.ist_heimspiel ? "Heim" : "Auswärts"} gegen {gegner} · {wochentagLang(effektivesSpielDatum(spiel))}, {formatDatum(effektivesSpielDatum(spiel))}
            </p>
          </div>
          <button onClick={onSchliessen} className="text-gray-400 shrink-0"><X size={18} /></button>
        </div>

        <div className="p-4 space-y-4">
          {entfallene.length > 0 && darfBearbeiten && (
            <div className="p-3 rounded-md text-xs" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
              {entfallene.length === 1 ? "Ein Spieler" : `${entfallene.length} Spieler`} aus der gespeicherten
              Aufstellung {entfallene.length === 1 ? "steht" : "stehen"} nicht mehr zur Verfügung.
              Reihenfolge und Doppel wurden neu vorgeschlagen — bitte prüfen und erneut speichern.
            </div>
          )}

          <div>
            <p className="text-xs text-gray-500 mb-2">Einzel-Reihenfolge</p>
            <div className="space-y-1">
              {reihenfolge.map((eintrag, i) => {
                const p = person(eintrag.spieler_id);
                return (
                  <div key={i} className="flex items-center gap-2 p-2 rounded-md border">
                    <span className="w-5 text-sm font-bold" style={{ color: COLORS.orange }}>{i + 1}.</span>
                    {darfBearbeiten ? (
                      <select
                        value={eintrag.spieler_id}
                        onChange={(e) => spielerTauschenGegen(i, e.target.value)}
                        className="flex-1 min-w-0 border rounded-md px-2 py-1 text-sm"
                      >
                        {!kandidaten.some((k) => k.id === eintrag.spieler_id) && (
                          <option value={eintrag.spieler_id}>— bitte auswählen —</option>
                        )}
                        {kandidaten.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.vorname} {k.nachname}
                            {k.offiziell?.lpz ? ` (LPZ ${k.offiziell.lpz})` : ""}
                            {k.istAushilfe ? " – Aushilfe" : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="flex-1 min-w-0 text-sm flex items-center gap-2">
                        <Avatar person={p} groesse={22} />
                        <span className="truncate">{p?.vorname} {p?.nachname}</span>
                        {p?.offiziell?.lpz && <span className="text-xs text-gray-400">LPZ {p.offiziell.lpz}</span>}
                        {p?.istAushilfe && (
                          <span className="text-[10px] px-1.5 rounded-full" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>Aushilfe</span>
                        )}
                      </span>
                    )}
                    {darfBearbeiten && (
                      <span className="flex flex-col shrink-0">
                        <button onClick={() => tauschen(i, -1)} className="text-gray-400 leading-none text-xs">▲</button>
                        <button onClick={() => tauschen(i, 1)} className="text-gray-400 leading-none text-xs">▼</button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs text-gray-500 mb-2">Doppel</p>
            <div className="space-y-1">
              {doppel.map((d, i) => (
                <div key={i} className="flex items-center gap-2 p-2 rounded-md border text-sm">
                  <span className="font-bold shrink-0" style={{ color: COLORS.petrol }}>Doppel {d.nr}</span>
                  {darfBearbeiten ? (
                    <>
                      {[0, 1].map((platz) => (
                        <select
                          key={platz}
                          value={d.spieler[platz] ?? ""}
                          onChange={(e) => doppelBesetzen(i, platz, e.target.value)}
                          className="flex-1 min-w-0 border rounded-md px-2 py-1 text-sm"
                        >
                          {reihenfolge.map((r, ri) => {
                            const p = person(r.spieler_id);
                            return (
                              <option key={r.spieler_id} value={r.spieler_id}>
                                {ri + 1}. {p ? `${p.vorname} ${p.nachname}` : "unbekannt"}
                              </option>
                            );
                          })}
                        </select>
                      ))}
                    </>
                  ) : (
                    <span className="flex-1 min-w-0 truncate">
                      {d.spieler.map((id) => {
                        const p = person(id);
                        return `${p?.vorname ?? ""} ${p?.nachname ?? ""}`;
                      }).join(" & ")}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {hinweise.length > 0 && darfBearbeiten && (
            <div className="p-3 rounded-md text-xs" style={{ background: "#FBE2DA", color: COLORS.orangeDeep }}>
              <p className="font-semibold mb-1">Bitte prüfen:</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {[...new Set(hinweise)].map((h, i) => <li key={i}>{h}</li>)}
              </ul>
              <p className="mt-2 opacity-80">
                Die Aufstellung folgt der Mannschaftsmeldung; Doppel 2 und 3 müssen nach Wertigkeit aufsteigen.
                Speichern ist trotzdem möglich — im Zweifel beim Staffelleiter nachfragen.
              </p>
            </div>
          )}

          {fehler && <p className="text-xs" style={{ color: COLORS.orangeDeep }}>{fehler}</p>}

          {gespeichertHinweis && !fehler && (
            <p className="text-xs px-3 py-2 rounded-md" style={{ background: "#DDF0EA", color: COLORS.petrol }}>
              Gespeichert. Du kannst den Bogen jetzt gleich drucken oder das Fenster schließen.
            </p>
          )}

          {(vorhanden || !darfBearbeiten) && reihenfolge.length > 0 && (
            <div className="space-y-1">
              <button
                onClick={bogenDrucken}
                className="w-full px-4 py-2 rounded-md text-sm font-semibold border flex items-center justify-center gap-2"
                style={{ borderColor: COLORS.petrol, color: COLORS.petrol }}
              >
                <FileText size={14} /> Aufstellungsbogen drucken oder als PDF sichern
              </button>
              {istTouchGeraet() && (
                <p className="text-[11px] text-gray-400 text-center">
                  Es öffnet sich das Teilen-Menü — dort „Drucken“ oder „In Dateien sichern“ wählen.
                </p>
              )}
            </div>
          )}

          {darfBearbeiten ? (
            <div className="flex gap-2">
              <button
                onClick={fertigstellen}
                disabled={speichern}
                className="px-4 py-2 rounded-md text-white text-sm font-semibold"
                style={{ background: COLORS.orange, opacity: speichern ? 0.6 : 1 }}
              >
                {speichern ? "Speichere…" : vorhanden ? "Aufstellung aktualisieren" : "Aufstellung fertigstellen"}
              </button>
              <button onClick={onSchliessen} className="px-4 py-2 rounded-md text-sm border">
                {gespeichertHinweis ? "Schließen" : "Abbrechen"}
              </button>
            </div>
          ) : (
            <button onClick={onSchliessen} className="px-4 py-2 rounded-md text-sm border">Schließen</button>
          )}

          {darfBearbeiten && (
            <p className="text-[11px] text-gray-400">
              Alle aufgestellten Spieler werden per E-Mail informiert, sofern sie das nicht abgeschaltet haben.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Profilbild ---------- */

function Avatar({ person, groesse = 32, className = "" }) {
  const initialen = `${person?.vorname?.[0] ?? ""}${person?.nachname?.[0] ?? ""}`.toUpperCase();
  const stil = { width: groesse, height: groesse, background: COLORS.petrol };

  if (person?.avatar_url) {
    return (
      <img
        src={person.avatar_url}
        alt={`${person.vorname ?? ""} ${person.nachname ?? ""}`}
        className={`rounded-full object-cover shrink-0 ${className}`}
        style={{ width: groesse, height: groesse }}
      />
    );
  }
  return (
    <div
      className={`rounded-full flex items-center justify-center text-white font-bold shrink-0 ${className}`}
      style={{ ...stil, fontSize: Math.round(groesse * 0.38), fontFamily: "Oswald, sans-serif" }}
    >
      {initialen}
    </div>
  );
}

/* ---------- Benachrichtigungen (Glocke in der Kopfzeile) ---------- */

function Benachrichtigungen({ profil, onOeffneUmfrage, onOeffneNachricht, onOeffneKalender, onOeffneSpieler }) {
  const [offen, setOffen] = useState(false);
  const [eintraege, setEintraege] = useState([]);
  const [ladend, setLadend] = useState(true);

  async function laden() {
    setLadend(true);
    const inSiebenTagen = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const [{ data: nachrichten }, { data: umfragen }, { data: ziele }, { data: antworten }, { data: termine }] = await Promise.all([
      supabase.from("nachrichten").select("id, von_id, inhalt, gesendet_am").eq("an_id", profil.id).eq("gelesen", false),
      supabase.from("umfragen").select("id, titel, endet_am, mannschaft_id").eq("aktiv", true),
      supabase.from("umfrage_ziele").select("umfrage_id, spieler_id"),
      supabase.from("umfrage_antworten").select("umfrage_id").eq("spieler_id", profil.id),
      supabase.from("kalender_ereignisse").select("id, titel, datum, mannschaft_id")
        .gte("datum", new Date().toISOString()).lte("datum", inSiebenTagen).order("datum"),
    ]);

    const liste = [];

    // Ungelesene Nachrichten je Absender zusammenfassen
    const nachSender = {};
    (nachrichten ?? []).forEach((n) => {
      if (!nachSender[n.von_id]) nachSender[n.von_id] = [];
      nachSender[n.von_id].push(n);
    });
    const senderIds = Object.keys(nachSender);
    if (senderIds.length > 0) {
      const { data: absender } = await supabase.from("profiles").select("id, vorname, nachname, avatar_url").in("id", senderIds);
      senderIds.forEach((id) => {
        const person = (absender ?? []).find((a) => a.id === id);
        const anzahl = nachSender[id].length;
        liste.push({
          art: "nachricht",
          id: `n-${id}`,
          person,
          titel: person ? `${person.vorname} ${person.nachname}` : "Neue Nachricht",
          text: anzahl === 1 ? nachSender[id][0].inhalt : `${anzahl} ungelesene Nachrichten`,
          zeit: nachSender[id].at(-1)?.gesendet_am,
          aktion: () => onOeffneNachricht(id),
        });
      });
    }

    // Umfragen, bei denen meine Stimme noch fehlt
    const beantwortet = new Set((antworten ?? []).map((a) => a.umfrage_id));
    const zielMap = {};
    (ziele ?? []).forEach((z) => {
      if (!zielMap[z.umfrage_id]) zielMap[z.umfrage_id] = [];
      zielMap[z.umfrage_id].push(z.spieler_id);
    });
    (umfragen ?? []).forEach((u) => {
      if (beantwortet.has(u.id)) return;
      if (u.endet_am && new Date(u.endet_am) <= new Date()) return;
      const zieleDerUmfrage = zielMap[u.id];
      const betrifftMich = !zieleDerUmfrage || zieleDerUmfrage.includes(profil.id);
      if (!betrifftMich) return;
      liste.push({
        art: "umfrage",
        id: `u-${u.id}`,
        titel: u.titel,
        text: u.endet_am ? `Abstimmung läuft bis ${formatDatum(u.endet_am)}` : "Deine Stimme fehlt noch",
        zeit: u.endet_am,
        aktion: () => onOeffneUmfrage(u.id),
      });
    });

    // Offene Kündigungen — nur für Admins und Mannschaftsführung
    if (profil.ist_admin || istTeamLeiter(profil)) {
      const { data: kuendigungen } = await supabase
        .from("konto_loeschungen")
        .select("id, spieler_name, erstellt_am")
        .eq("status", "offen");
      (kuendigungen ?? []).forEach((k) => {
        liste.push({
          art: "kuendigung",
          id: `k-${k.id}`,
          titel: `Kündigung: ${k.spieler_name}`,
          text: "Wartet auf deine Bestätigung",
          zeit: k.erstellt_am,
          aktion: () => onOeffneSpieler(),
        });
      });
    }

    // Seit dem letzten Kalenderbesuch neu angelegte Termine — auch weiter in der Zukunft
    const gesehenAm = profil.kalender_gesehen_am ? new Date(profil.kalender_gesehen_am) : null;
    const { data: neueTermine } = await supabase
      .from("kalender_ereignisse")
      .select("id, titel, datum, mannschaft_id, erstellt_am, anhang_name")
      .gte("datum", new Date().toISOString())
      .order("erstellt_am", { ascending: false });

    const neuIds = new Set();
    (neueTermine ?? []).forEach((t) => {
      if (t.mannschaft_id && t.mannschaft_id !== profil.mannschaft_id) return;
      if (!t.erstellt_am) return;
      if (gesehenAm && new Date(t.erstellt_am) <= gesehenAm) return;
      neuIds.add(t.id);
      liste.push({
        art: "neuerTermin",
        id: `nt-${t.id}`,
        titel: `Neuer Termin: ${t.titel}`,
        text:
          new Date(t.datum).toLocaleString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) +
          " Uhr" + (t.anhang_name ? " · mit PDF" : ""),
        zeit: t.datum,
        aktion: () => onOeffneKalender(),
      });
    });

    // Termine der nächsten sieben Tage
    (termine ?? []).forEach((t) => {
      if (t.mannschaft_id && t.mannschaft_id !== profil.mannschaft_id) return;
      if (neuIds.has(t.id)) return; // steht schon als neuer Termin in der Liste
      liste.push({
        art: "termin",
        id: `t-${t.id}`,
        titel: t.titel,
        text: new Date(t.datum).toLocaleString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " Uhr",
        zeit: t.datum,
        aktion: () => onOeffneKalender(),
      });
    });

    setEintraege(liste);
    setLadend(false);
  }

  useEffect(() => { laden(); }, [profil.id]);

  // Beim Zurückkehren zur App neu prüfen
  useEffect(() => {
    function beiRueckkehr() {
      if (document.visibilityState === "visible") laden();
    }
    document.addEventListener("visibilitychange", beiRueckkehr);
    return () => document.removeEventListener("visibilitychange", beiRueckkehr);
  }, [profil.id]);

  const zuErledigen = eintraege.filter((e) => e.art !== "termin").length;
  const symbole = { nachricht: MessageSquare, umfrage: Vote, termin: CalendarDays, neuerTermin: CalendarPlus, kuendigung: AlertTriangle };

  return (
    <div className="relative">
      <button onClick={() => { setOffen(!offen); if (!offen) laden(); }} className="relative flex items-center" title="Benachrichtigungen">
        <Bell size={18} className={zuErledigen > 0 ? "" : "text-gray-400"} style={zuErledigen > 0 ? { color: COLORS.orange } : {}} />
        {zuErledigen > 0 && (
          <span
            className="absolute -top-1.5 -right-1.5 text-white text-[9px] font-bold rounded-full min-w-[15px] h-[15px] flex items-center justify-center px-1"
            style={{ background: COLORS.orange }}
          >
            {zuErledigen}
          </span>
        )}
      </button>

      {offen && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOffen(false)} />
          <div className="absolute right-0 mt-3 w-80 max-w-[85vw] bg-white rounded-lg border shadow-xl z-40 overflow-hidden">
            <div className="px-4 py-2.5 border-b flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: COLORS.anthracite }}>Neu für dich</span>
              {ladend && <span className="text-[10px] text-gray-400">lädt…</span>}
            </div>
            <div className="max-h-[60vh] overflow-y-auto divide-y">
              {eintraege.length === 0 && !ladend ? (
                <p className="px-4 py-6 text-sm text-gray-400 text-center">Alles erledigt — nichts Neues.</p>
              ) : (
                eintraege.map((e) => {
                  const Symbol = symbole[e.art];
                  return (
                    <button
                      key={e.id}
                      onClick={() => { setOffen(false); e.aktion(); }}
                      className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-gray-50"
                    >
                      {e.person ? (
                        <Avatar person={e.person} groesse={28} className="mt-0.5" />
                      ) : (
                        <span
                          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                          style={e.art === "termin" ? { background: "#E4F2EE", color: COLORS.petrol } : { background: "#FBE2DA", color: COLORS.orangeDeep }}
                        >
                          <Symbol size={13} />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium truncate" style={{ color: COLORS.anthracite }}>{e.titel}</span>
                        <span className="block text-xs text-gray-500 truncate">{e.text}</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Hinweis auf eine neuere Fassung ----------
   Ohne diesen Abgleich bleiben Geräte, auf denen die App vom Home-Bildschirm
   gestartet wird, auf einer zwischengespeicherten index.html sitzen und
   bekommen Korrekturen erst zufällig mit. Beim Build entsteht ein Stempel,
   der hier gegen die Datei version.json auf dem Server geprüft wird. */

const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : null;

function NeueVersionHinweis() {
  const [neueFassung, setNeueFassung] = useState(false);

  useEffect(() => {
    if (!APP_VERSION) return; // im Entwicklungsmodus nicht gesetzt
    let abgebrochen = false;

    async function pruefen() {
      try {
        const antwort = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, {
          cache: "no-store",
        });
        if (!antwort.ok) return;
        const daten = await antwort.json();
        if (!abgebrochen && daten?.version && daten.version !== APP_VERSION) setNeueFassung(true);
      } catch {
        // Offline oder Datei nicht erreichbar — dann eben beim nächsten Versuch
      }
    }

    pruefen();
    const uhr = setInterval(pruefen, 15 * 60 * 1000);
    // Beim Zurückkehren zur App erneut prüfen: Genau dann fällt es am wenigsten auf
    const beiRueckkehr = () => { if (document.visibilityState === "visible") pruefen(); };
    document.addEventListener("visibilitychange", beiRueckkehr);

    return () => {
      abgebrochen = true;
      clearInterval(uhr);
      document.removeEventListener("visibilitychange", beiRueckkehr);
    };
  }, []);

  if (!neueFassung) return null;

  return (
    <div
      className="fixed left-0 right-0 bottom-0 z-50 px-4 py-3 flex items-center justify-between gap-3"
      style={{ background: COLORS.petrolDark, color: "#fff" }}
    >
      <span className="text-sm">Es gibt eine neuere Version der App.</span>
      <button
        onClick={() => window.location.reload()}
        className="text-sm font-semibold px-3 py-1.5 rounded-md shrink-0"
        style={{ background: COLORS.orange, color: "#fff" }}
      >
        Jetzt laden
      </button>
    </div>
  );
}

// Einsprung aus einer E-Mail: Die Adresse nennt das Ziel — ?umfrage=…, ?bericht=…, ?spiel=…, ?verlegung=… oder
// ?seite=kalender. Nach der Anmeldung öffnet die App dann direkt dieses Ziel. Der Wert wird beim Laden der Seite
// gemerkt, damit er die Anmeldung übersteht.
const EINSPRUNG_SCHLUESSEL = ["umfrage", "bericht", "spiel", "verlegung", "seite"];
const EINSPRUNG = (() => {
  try {
    if (typeof window === "undefined") return null;
    const p = new URLSearchParams(window.location.search);
    const e = {};
    for (const k of EINSPRUNG_SCHLUESSEL) {
      const wert = p.get(k);
      // Nur unbedenkliche Zeichen: Der Wert landet später in Datenbankabfragen
      if (wert && /^[A-Za-z0-9_-]{4,64}$/.test(wert)) e[k] = wert;
    }
    return Object.keys(e).length > 0 ? e : null;
  } catch {
    return null;
  }
})();

export default function App() {
  const [profil, setProfil] = useState(null);
  const [sessionGeprueft, setSessionGeprueft] = useState(false);
  const [tab, setTab] = useState("dashboard");
  const [zielUmfrageId, setZielUmfrageId] = useState(null);
  const [einsprung, setEinsprung] = useState(EINSPRUNG);
  const [zielSpielId, setZielSpielId] = useState(null); // Spiel, zu dem die Spielerplanung springen soll (aus einer Mail)
  const [zielBerichtId, setZielBerichtId] = useState(null); // vom Dashboard angesprungener Spielbericht
  const [zielVerlegungSpielId, setZielVerlegungSpielId] = useState(null); // Spiel, dessen Verlegung die Mannschaftsführung prüfen soll
  const [zielSpielerId, setZielSpielerId] = useState(null);
  const [navOpen, setNavOpen] = useState(false);
  const [saisons, setSaisons] = useState([]);
  const [saisonsGeladen, setSaisonsGeladen] = useState(false);
  const [mannschaften, setMannschaften] = useState([]);
  const [ausgewaehlteMannschaftId, setAusgewaehlteMannschaftId] = useState(null);
  const [passwortZuruecksetzen, setPasswortZuruecksetzen] = useState(false);

  // Link aus einer E-Mail: nach der Anmeldung direkt zum Ziel springen und die Adresse wieder aufräumen
  useEffect(() => {
    if (!einsprung || !profil?.id) return;
    const e = einsprung;
    setEinsprung(null);
    try {
      const u = new URL(window.location.href);
      EINSPRUNG_SCHLUESSEL.forEach((k) => u.searchParams.delete(k));
      window.history.replaceState({ tab: "dashboard" }, "", u.pathname + u.search + u.hash);
    } catch {
      // Adresse bleibt, wie sie ist — harmlos
    }

    if (e.umfrage) {
      setZielUmfrageId(e.umfrage);
      setTab("umfragen");
    } else if (e.bericht) {
      setZielBerichtId(e.bericht);
      setTab("berichte");
    } else if (e.seite === "kalender") {
      setTab("kalender");
    } else if (e.verlegung || e.spiel) {
      // Das Spiel gehört zu einer Mannschaft: erst die richtige Mannschaft wählen, dann zur Spielerplanung
      const spielId = e.verlegung || e.spiel;
      (async () => {
        const { data: spiel } = await supabase.from("verbands_spiele").select("saison_id").eq("id", spielId).maybeSingle();
        const { data: saison } = spiel
          ? await supabase.from("saisons").select("mannschaft_id").eq("id", spiel.saison_id).maybeSingle()
          : { data: null };
        if (saison?.mannschaft_id) setAusgewaehlteMannschaftId(saison.mannschaft_id);
        if (e.verlegung) setZielVerlegungSpielId(spielId);
        else setZielSpielId(spielId);
        setTab("planung");
      })();
    }
  }, [einsprung, profil?.id]);

  // Android-Zurücktaste: erst offene Ebenen schließen, dann zum vorherigen Reiter
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.history.replaceState({ tab: "dashboard" }, "");
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.history.state?.tab === tab) return;
    window.history.pushState({ tab }, "");
  }, [tab]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function beiZurueck(ereignis) {
      // Offenes Menü zählt als eigener Schritt
      if (navOpen) {
        setNavOpen(false);
        window.history.pushState({ tab }, "");
        return;
      }
      const ziel = ereignis.state?.tab;
      if (ziel) setTab(ziel);
    }
    window.addEventListener("popstate", beiZurueck);
    return () => window.removeEventListener("popstate", beiZurueck);
  }, [navOpen, tab]);

  useEffect(() => {
    // Aufruf zählen — einmal je Sitzung, nicht bei jedem Wechsel des Menüpunkts.
    // sessionStorage, damit ein Neuladen des Browsers als neuer Aufruf zählt,
    // ein Tab-Wechsel innerhalb der App aber nicht.
    if (!profil?.id) return;
    if (typeof window === "undefined") return;
    const schluessel = `nutzung-gezaehlt-${profil.id}`;
    let schonGezaehlt = false;
    try {
      schonGezaehlt = Boolean(sessionStorage.getItem(schluessel));
    } catch {
      // Privater Modus o. ä. — dann zählen wir eben bei jedem Aufbau
    }
    if (schonGezaehlt) return;

    // Fehler sichtbar machen: Ein stiller Aufruf verschluckt Probleme mit
    // Rechten oder fehlender Funktion, und die Statistik bleibt grundlos leer.
    (async () => {
      const { error } = await supabase.rpc("nutzung_zaehlen");
      if (error) {
        console.warn("Nutzung konnte nicht gezählt werden:", error.message);
        return;
      }
      try {
        sessionStorage.setItem(schluessel, "1");
      } catch {
        // nicht schlimm
      }
    })();
  }, [profil?.id]);

  useEffect(() => {
    // Beim Öffnen des Kalenders gelten alle bis dahin angelegten Termine als gesehen
    if (tab !== "kalender" || !profil?.id) return;
    const jetzt = new Date().toISOString();
    supabase.from("profiles").update({ kalender_gesehen_am: jetzt }).eq("id", profil.id).then(() => {
      setProfil((vorher) => (vorher ? { ...vorher, kalender_gesehen_am: jetzt } : vorher));
    });
  }, [tab, profil?.id]);

  useEffect(() => {
    // Kommt jemand über den Link aus der "Passwort vergessen"-Mail, meldet Supabase
    // das als PASSWORD_RECOVERY. Dann zeigen wir die Maske für ein neues Passwort,
    // statt ihn direkt ins Dashboard zu lassen.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((ereignis) => {
      if (ereignis === "PASSWORD_RECOVERY") setPasswortZuruecksetzen(true);
    });
    // Falls das Ereignis schon vor dem Registrieren durchgelaufen ist, zusätzlich die Adresse prüfen
    if (typeof window !== "undefined" && window.location.hash.includes("type=recovery")) {
      setPasswortZuruecksetzen(true);
    }
    return () => subscription?.unsubscribe();
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session) {
        const { data } = await supabase.from("profiles").select("*").eq("id", session.user.id).single();
        if (data) setProfil(data);
      }
      setSessionGeprueft(true);
    });
  }, []);

  useEffect(() => {
    if (!profil) return;
    supabase.from("saisons").select("*").order("erstellt_am", { ascending: false }).then(({ data }) => {
      setSaisons(data ?? []);
      setSaisonsGeladen(true);
    });
    supabase.from("mannschaften").select("*").then(({ data }) => {
      setMannschaften(sortiereMannschaften(data));
      setAusgewaehlteMannschaftId((aktuell) => aktuell ?? profil.mannschaft_id);
    });
  }, [profil]);

  async function abmelden() {
    await supabase.auth.signOut();
    setProfil(null);
    setTab("dashboard");
  }

  if (!sessionGeprueft) {
    return <div className="min-h-screen flex items-center justify-center text-gray-400 text-sm">Lade…</div>;
  }

  if (passwortZuruecksetzen) {
    return (
      <PasswortNeuVergeben
        onFertig={async () => {
          if (typeof window !== "undefined") window.history.replaceState(null, "", window.location.pathname);
          setPasswortZuruecksetzen(false);
          const { data: { session } } = await supabase.auth.getSession();
          if (session) {
            const { data } = await supabase.from("profiles").select("*").eq("id", session.user.id).single();
            if (data) setProfil(data);
          }
        }}
      />
    );
  }

  if (!profil) return <Login onLogin={setProfil} />;

  if (profil.muss_passwort_aendern) {
    return <ErstesPasswortAendern profil={profil} onFertig={() => setProfil({ ...profil, muss_passwort_aendern: false })} />;
  }

  if (!profil.onboarding_gesehen) {
    return <OnboardingTour profil={profil} onFertig={() => setProfil({ ...profil, onboarding_gesehen: true })} />;
  }

  const darfLeiten = profil.ist_admin || istTeamLeiter(profil);
  // Punkte mit nurLeitung sieht nur die Mannschaftsführung
  const sichtbareBasis = NAV_BASIS.filter((p) => !p.nurLeitung || darfLeiten);
  const nav = darfLeiten
    ? [...sichtbareBasis, { key: "mannschaften", label: "Mannschaften", icon: Shield }, { key: "spieler", label: "Spieler", icon: UserPlus }]
    : sichtbareBasis;

  const titles = {
    dashboard: "Dashboard",
    tabelle: "Aktuelle Tabelle",
    ergebnisse: "Ergebnisse",
    turniere: "Vereinsturniere",
    planung: "Spielerplanung",
    kalender: "Ereigniskalender",
    kader: "Kader",
    umfragen: "Umfragen",
    nachrichten: "Nachrichten",
    einstellungen: "Einstellungen",
    mannschaften: "Mannschaften",
    spieler: "Spieler",
  };

  const aktiveSaison = saisons.find((s) => s.aktiv && s.mannschaft_id === profil.mannschaft_id) ?? null;
  const mannschaftsAbhaengigeTabs = ["tabelle", "ergebnisse", "planung", "kader", "analyse"];
  const effektiveMannschaftId = mannschaftsAbhaengigeTabs.includes(tab) ? (ausgewaehlteMannschaftId ?? profil.mannschaft_id) : profil.mannschaft_id;
  const angezeigteSaison = saisons.find((s) => s.aktiv && s.mannschaft_id === effektiveMannschaftId) ?? null;
  const eigeneMannschaft = mannschaften.find((m) => m.id === profil.mannschaft_id) ?? null;
  const eigenesMannschaftsLogo = logoFuerMannschaft(eigeneMannschaft);

  return (
    <div className="h-[100dvh] flex overflow-hidden" style={{ background: COLORS.paper, fontFamily: "Inter, sans-serif" }}>
      <AenderungsPopup profil={profil} />
      <UmfrageEskalation profil={profil} />
      <NeueVersionHinweis />
      {/* Abdunkelnder Hintergrund, solange das Menü auf dem Handy offen ist —
          verhindert außerdem, dass Inhalte dahinter durchscheinen */}
      {navOpen && (
        <div
          className="fixed inset-0 z-30 md:hidden"
          style={{ background: "rgba(0,0,0,0.45)" }}
          onClick={() => setNavOpen(false)}
        />
      )}

      <aside
        className={`fixed md:static z-40 md:z-auto h-[100dvh] md:h-full w-64 flex flex-col transition-transform ${navOpen ? "translate-x-0" : "-translate-x-full"} md:translate-x-0`}
        style={{ background: COLORS.petrolDark }}
      >
        <div className="p-5 border-b shrink-0" style={{ borderColor: "rgba(255,255,255,0.1)" }}>
          {eigenesMannschaftsLogo ? (
            // Das Mannschaftslogo trägt Vereinsname und Mannschaft bereits in sich
            <img src={eigenesMannschaftsLogo} alt={`TTV 97 Kamenz — ${eigeneMannschaft?.name ?? ""}`} className="w-full max-w-[190px]" />
          ) : (
            <div className="flex items-center gap-3">
              <img src={logoKlein} alt="TTV 97 Kamenz Logo" className="w-10 h-10 rounded-lg object-cover shrink-0" />
              <div>
                <p className="text-white text-sm font-bold leading-tight" style={{ fontFamily: "Oswald, sans-serif" }}>TTV 97 KAMENZ</p>
                <p className="text-[10px] uppercase tracking-widest" style={{ color: COLORS.orange }}>
                  {eigeneMannschaft?.name ?? "e. V."}
                </p>
              </div>
            </div>
          )}
        </div>
        <nav className="p-3 space-y-1 flex-1 overflow-y-auto">
          {nav.map((n) => (
            <button
              key={n.key}
              onClick={() => { setTab(n.key); setNavOpen(false); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition"
              style={tab === n.key ? { background: COLORS.orange, color: "white", fontWeight: 600 } : { color: "rgba(255,255,255,0.75)" }}
            >
              <n.icon size={16} />
              {n.label}
            </button>
          ))}
        </nav>
        <div className="p-3 border-t shrink-0" style={{ borderColor: "rgba(255,255,255,0.1)" }}>
          <button onClick={abmelden} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm" style={{ color: "rgba(255,255,255,0.6)" }}>
            <LogOut size={16} /> Abmelden
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header
          className="flex items-center justify-between px-6 py-4 bg-white border-b sticky top-0 z-10"
          style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
        >
          <div className="flex items-center gap-3">
            <button className="md:hidden" onClick={() => setNavOpen(!navOpen)}><Menu size={20} /></button>
            <h2 className="text-lg font-bold" style={{ color: COLORS.anthracite, fontFamily: "Oswald, sans-serif" }}>{titles[tab]}</h2>
          </div>
          <div className="flex items-center gap-4">
            <Benachrichtigungen
              profil={profil}
              onOeffneUmfrage={(umfrageId) => { setZielUmfrageId(umfrageId); setTab("umfragen"); }}
              onOeffneNachricht={(spielerId) => { setZielSpielerId(spielerId); setTab("nachrichten"); }}
              onOeffneKalender={() => setTab("kalender")}
              onOeffneSpieler={() => setTab("spieler")}
            />
            <button onClick={() => setTab("einstellungen")} title="Mein Profil">
              <Avatar person={profil} groesse={32} />
            </button>
          </div>
        </header>
        <main className="p-6 overflow-y-auto flex-1">
          {tab === "einstellungen" ? (
            <Einstellungen profil={profil} onProfilGeaendert={setProfil} />
          ) : tab === "umfragen" ? (
            <Umfragen profil={profil} zielUmfrageId={zielUmfrageId} />
          ) : tab === "nachrichten" ? (
            <Nachrichten profil={profil} zielSpielerId={zielSpielerId} />
          ) : tab === "turniere" ? (
            <Turniere profil={profil} />
          ) : tab === "mannschaften" ? (
            (profil.ist_admin || istTeamLeiter(profil)) && <Mannschaftsverwaltung profil={profil} saisons={saisons} onSaisonsGeaendert={setSaisons} />
          ) : tab === "spieler" ? (
            (profil.ist_admin || istTeamLeiter(profil)) && <Spielerverwaltung profil={profil} />
          ) : !saisonsGeladen ? (
            <Leerzustand text="Lade Saison…" />
          ) : tab === "dashboard" && !aktiveSaison ? (
            <div className="bg-white rounded-lg border p-6 text-sm text-gray-500 max-w-md">
              Es ist noch keine aktive Saison hinterlegt.{" "}
              {profil.ist_admin ? "Lege in den Einstellungen eine an." : "Bitte den Admin kontaktieren."}
            </div>
          ) : (
            <>
              {tab === "dashboard" && (
                <Dashboard
                  saison={aktiveSaison}
                  profil={profil}
                  onOeffneBericht={(berichtId) => {
                    setZielBerichtId(berichtId);
                    setTab("berichte");
                  }}
                  onOeffneUmfrage={(umfrageId) => {
                    setZielUmfrageId(umfrageId);
                    setTab("umfragen");
                  }}
                  onOeffneNachricht={(spielerId) => {
                    setZielSpielerId(spielerId);
                    setTab("nachrichten");
                  }}
                  onOeffneKalender={() => setTab("kalender")}
                  onOeffneVerlegung={(mannschaftId, spielId) => {
                    setAusgewaehlteMannschaftId(mannschaftId);
                    setZielVerlegungSpielId(spielId);
                    setTab("planung");
                  }}
                />
              )}

              {mannschaftsAbhaengigeTabs.includes(tab) && mannschaften.length > 1 && (
                <div className="flex flex-wrap gap-2 mb-4">
                  {mannschaften.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setAusgewaehlteMannschaftId(m.id)}
                      className="px-4 py-1.5 rounded-full text-sm font-semibold transition"
                      style={
                        effektiveMannschaftId === m.id
                          ? { background: COLORS.orange, color: "white" }
                          : { background: "#fff", color: COLORS.anthracite, border: "1px solid #ddd" }
                      }
                    >
                      {m.name}{m.id === profil.mannschaft_id ? " (eigene)" : ""}
                    </button>
                  ))}
                </div>
              )}

              {mannschaftsAbhaengigeTabs.includes(tab) && !angezeigteSaison ? (
                <div className="bg-white rounded-lg border p-6 text-sm text-gray-500 max-w-md">
                  Für diese Mannschaft ist noch keine aktive Saison hinterlegt.{" "}
                  {profil.ist_admin ? "Lege in den Einstellungen eine an." : "Bitte den Admin kontaktieren."}
                </div>
              ) : (
                <>
                  {tab === "tabelle" && <Tabelle saison={angezeigteSaison} profil={profil} />}
                  {tab === "ergebnisse" && <Ergebnisse saison={angezeigteSaison} profil={profil} />}
                  {tab === "planung" && (
                    <Spielerplanung
                      saison={angezeigteSaison}
                      profil={profil}
                      onOeffneUmfragen={(umfrageId) => { setZielUmfrageId(umfrageId); setTab("umfragen"); }}
                      zielVerlegungSpielId={zielVerlegungSpielId}
                      onZielVerlegungVerbraucht={() => setZielVerlegungSpielId(null)}
                      zielSpielId={zielSpielId}
                      onZielSpielVerbraucht={() => setZielSpielId(null)}
                    />
                  )}
                  {tab === "kader" && <Kader saison={angezeigteSaison} profil={profil} />}
                  {tab === "analyse" && <Analyse saison={angezeigteSaison} profil={profil} />}
                </>
              )}

              {tab === "berichte" && (
                <Spielberichte
                  profil={profil}
                  zielBerichtId={zielBerichtId}
                  onZielVerbraucht={() => setZielBerichtId(null)}
                />
              )}

              {tab === "kalender" && <Kalender profil={profil} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
