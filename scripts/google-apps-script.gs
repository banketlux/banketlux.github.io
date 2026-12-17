/**
 * BanketLux — Google Apps Script backend za upite sa sajta (banketlux.github.io)
 *
 * UPUTSTVO ZA POSTAVLJANJE (2 minuta, 100% besplatno):
 * 1. Otvori https://sheets.new i nazovi tabelu "BanketLux Upiti".
 * 2. U gornjem meniju klikni: Extensions (Dodaci) -> Apps Script.
 * 3. Obriši postojeći kod i nalepi ceo ovaj fajl.
 * 4. Izmeni API_TOKEN ispod u neku tvoju tajnu reč/šifru (npr. "BLux-2026-Uzice-9482").
 *    (Opciono: upiši svoj mejl u NOTIFY_EMAIL ako želiš i instant mejl čim stigne upit.)
 * 5. Klikni Deploy (Primeni) -> New deployment -> tip: Web app
 *    - Execute as: Me (Ja)
 *    - Who has access: Anyone (Bilo ko)
 * 6. Klikni Deploy, odobri dozvole svom Google nalogu i kopiraj Web app URL
 *    (izgleda ovako: https://script.google.com/macros/s/AKfycb.../exec).
 * 7. Taj URL unesi:
 *    - u BanketLux Android aplikaciji: Podešavanja -> Upiti sa sajta (URL + API_TOKEN)
 *    - u sajtu js/app.js u promenljivu WEB_INQUIRY_ENDPOINT (samo URL, BEZ tokena!).
 */

var SHEET_NAME = "Upiti";

// PROMENI OVO u sopstvenu tajnu šifru (istu tu šifru unesi u BanketLux Android app -> Podešavanja)
var API_TOKEN = "PROMENI_OVU_TAJNU_SIFRU_2026";

// Opciono: upiši svoju email adresu ako želiš i instant email obaveštenje za svaki novi upit
var NOTIFY_EMAIL = "";

var HEADERS = [
  "ID",
  "Primljeno",
  "Ime i prezime",
  "Telefon",
  "Datum događaja",
  "Lokacija",
  "Odabrana oprema",
  "Napomena",
  "Status",
  "Preuzeto u app"
];

function getOrCreateSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function cleanStr_(val, maxLen) {
  if (val === null || val === undefined) return "";
  return String(val).trim().slice(0, maxLen);
}

function isTokenValid_(token) {
  if (!API_TOKEN || API_TOKEN === "PROMENI_OVU_TAJNU_SIFRU_2026") return false;
  return String(token || "") === String(API_TOKEN);
}

/**
 * Prima novi upit sa sajta (POST iz browsera sa Content-Type: text/plain;charset=utf-8).
 * Javni endpoint — ne zahteva API_TOKEN i nikad ne vraća tuđe podatke.
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "";
    var data = raw ? JSON.parse(raw) : {};

    // Honeypot zaštita od botova (skriveno polje na formi koje ljudi ne popunjavaju)
    if (cleanStr_(data.website, 100) !== "") {
      return jsonOut_({ ok: true, id: "ignored" });
    }

    var name = cleanStr_(data.name, 120);
    var phone = cleanStr_(data.phone, 40);
    var eventDate = cleanStr_(data.eventDate, 20);
    var location = cleanStr_(data.location, 120);
    var equipment = cleanStr_(data.equipment, 400);
    var notes = cleanStr_(data.notes, 1000);

    var digits = phone.replace(/\D/g, "");
    if (name.length < 2 || digits.length < 6) {
      return jsonOut_({ ok: false, error: "Ime i telefon su obavezni." });
    }

    var nowIso = new Date().toISOString();
    var id = "web_" + Date.now() + "_" + Math.floor(1000 + Math.random() * 9000);

    var sheet = getOrCreateSheet_();
    sheet.appendRow([
      id,
      nowIso,
      name,
      phone,
      eventDate,
      location,
      equipment,
      notes,
      "NEW",
      ""
    ]);

    if (NOTIFY_EMAIL && NOTIFY_EMAIL.indexOf("@") > 0) {
      try {
        var subject = "BanketLux novi upit: " + name + (eventDate ? " (" + eventDate + ")" : "");
        var body = [
          "Stigao je novi upit sa sajta banketlux.github.io:",
          "",
          "Ime i prezime: " + name,
          "Telefon: " + phone,
          "Datum događaja: " + (eventDate || "Nije naveden"),
          "Lokacija: " + (location || "Nije navedena"),
          "Odabrana oprema: " + (equipment || "Po dogovoru"),
          "Napomena: " + (notes || "-"),
          "",
          "Upit će automatski stići i u BanketLux aplikaciju."
        ].join("\n");
        MailApp.sendEmail(NOTIFY_EMAIL, subject, body);
      } catch (mailErr) {
        // Neuspeh mejla ne sme da poništi sačuvan upit u tabeli.
      }
    }

    return jsonOut_({ ok: true, id: id });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/**
 * Poziva isključivo BanketLux Android aplikacija uz tajni API_TOKEN:
 * - ?action=ping&token=...
 * - ?action=list&token=...
 * - ?action=ack&token=...&ids=web_1,web_2
 */
function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  if (!isTokenValid_(params.token)) {
    return jsonOut_({ ok: false, error: "Neispravan token." });
  }

  var action = String(params.action || "list");
  if (action === "ping") {
    return jsonOut_({ ok: true, service: "BanketLux Web Inquiries" });
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var sheet = getOrCreateSheet_();
    var lastRow = sheet.getLastRow();

    if (action === "list") {
      if (lastRow <= 1) {
        return jsonOut_({ ok: true, inquiries: [] });
      }
      var rows = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
      var list = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var status = String(r[8] || "").trim().toUpperCase();
        if (status === "NEW") {
          list.push({
            id: String(r[0] || ""),
            createdAt: formatCellDate_(r[1]),
            name: String(r[2] || ""),
            phone: String(r[3] || ""),
            eventDate: formatEventDate_(r[4]),
            location: String(r[5] || ""),
            equipment: String(r[6] || ""),
            notes: String(r[7] || "")
          });
        }
      }
      return jsonOut_({ ok: true, inquiries: list });
    }

    if (action === "ack") {
      var idsParam = String(params.ids || "");
      var wanted = {};
      idsParam.split(",").forEach(function (part) {
        var trimmed = part.trim();
        if (trimmed) wanted[trimmed] = true;
      });
      var ackCount = 0;
      if (lastRow > 1 && Object.keys(wanted).length > 0) {
        var allRows = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
        var nowIso = new Date().toISOString();
        for (var j = 0; j < allRows.length; j++) {
          var rowId = String(allRows[j][0] || "");
          if (wanted[rowId] && String(allRows[j][8] || "").toUpperCase() !== "IMPORTED") {
            sheet.getRange(j + 2, 9, 1, 2).setValues([["IMPORTED", nowIso]]);
            ackCount++;
          }
        }
      }
      return jsonOut_({ ok: true, acknowledged: ackCount });
    }

    return jsonOut_({ ok: false, error: "Nepoznata akcija: " + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function formatCellDate_(val) {
  if (val instanceof Date) return val.toISOString();
  return String(val || "");
}

function formatEventDate_(val) {
  if (val instanceof Date) {
    var y = val.getFullYear();
    var m = ("0" + (val.getMonth() + 1)).slice(-2);
    var d = ("0" + val.getDate()).slice(-2);
    return y + "-" + m + "-" + d;
  }
  return String(val || "").trim();
}
