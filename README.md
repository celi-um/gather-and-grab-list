# PackIn

Erstelle eine moderne, mobilfreundliche Web-App auf Deutsch für gemeinsame Mitbringlisten ohne Login für Gäste, aber mit einem geschützten Admin-Bereich zum Erstellen und Verwalten mehrerer getrennter Listen.



1. Datenbank-Anbindung (Google Apps Script API):

Nutze ausschließlich diese Web-App-URL als Backend: https://script.google.com/macros/s/AKfycbwXwyvso6TiTAhD5qz4Rf0DPDF1mZWgHAD5u2PssCUoeO_ZXS4BimCazj93U1AosbFD/exec

Das Admin-Passwort lautet: ListenmitbringenCeli

- Wichtig für Google Apps Script: Sende alle POST-Requests mit Content-Type: text/plain;charset=utf-8 (JSON als String im Body) und folge Redirects, damit keine CORS-Fehler auftreten.

- Einzelne Liste laden (GET ?listId=XYZ): Gibt { list: { listId, title, date }, items: [{ itemId, category, itemName, note, neededQty, claims: [{ claimId, name, qty, note }] }] } zurück. Aktualisiere die Daten automatisch alle 8 Sekunden unbemerkt im Hintergrund.

- Admin-Übersicht laden (GET ?action=adminLists&adminKey=PASSWORT): Gibt { lists: [{ listId, title, date, sheetName }] } zurück.

- Neue Liste erstellen (POST): Body {"action":"createList","adminKey":"...","title":"...","date":"..."} -> gibt {"success":true,"listId":"..."} zurück.

- Artikel hinzufügen (POST): Body {"action":"addItem","listId":"...","category":"...","itemName":"...","note":"...","neededQty":1}.

- Artikel mitbringen (POST): Body {"action":"claimItem","listId":"...","itemId":"...","name":"...","qty":1,"note":"..."} -> gibt {"success":true,"claimId":"..."} zurück.

- Eintrag wieder austragen (POST): Body {"action":"unclaimItem","listId":"...","itemId":"...","claimId":"..."}.

- Artikel komplett löschen (POST): Body {"action":"deleteItem","adminKey":"...","listId":"...","itemId":"..."}.



2. Rollen & Ansichten:

- Gäste-Ansicht (URL mit ?list=LIST_ID):

  - Gäste sehen ausschließlich diese eine Liste und haben keinen Zugriff auf die Übersicht anderer Listen.

  - Artikel sammeln: Jeder Gast kann neue Artikel zur Liste hinzufügen (Artikelname als Pflichtfeld; Kategorie wie z. B. Essen, Getränke, Zubehör sowie Notiz und benötigte Stückzahl sind optional, Standard-Stückzahl = 1). Wenn Stückzahl = 1, zeige nur den Artikelnamen ohne "1×" an; bei mehr als 1 zeige z. B. "3× Baguette" und wie viele davon noch offen sind.

  - Für Artikel eintragen: Bei offenen Artikeln gibt es den Button "Ich bring’s mit". Dort trägt man seinen Namen ein (im localStorage merken, damit man ihn nicht mehrfach tippen muss), optional eine kurze Notiz und – falls mehr als 1 Stück offen ist – die gewünschte Teilmenge (Standard = 1 bzw. Restmenge). Alle eingetragenen Personen werden übersichtlich beim Artikel angezeigt.

  - Wieder austragen: Über ein kleines "×" neben einem Eintrag kann man einen Eintrag wieder entfernen (mit kurzer Sicherheitsabfrage "Wirklich austragen?").

  - Übersicht: Fortschrittsbalken oben und Filter ("Alle" / "Noch offen") sowie Gruppierung/Filter nach Kategorie.

- Admin-Bereich (Startseite ohne ?list= Parameter):

  - Geschützt durch Eingabe des Admin-Passworts (wird im localStorage gespeichert, damit man es als Admin am eigenen Handy nicht ständig neu tippen muss).

  - Nach Eingabe des Passworts sieht man alle eigenen Listen (z. B. Silvester, Geburtstag), kann mit einem Klick den jeweiligen Einladungs-Link samt Text für WhatsApp kopieren, die Liste direkt öffnen oder eine neue Liste (Titel + optionales Datum) anlegen.

  - Wenn der Admin eine Liste öffnet (und das Admin-Passwort im localStorage gespeichert ist), erscheint bei jedem Artikel zusätzlich ein kleines Papierkorb-Icon, um Artikel bei Bedarf komplett zu löschen.



3. Design:

- Sauberes, freundliches Kartendesign, perfekt für iOS- und Android-Smartphones mit großen Tippflächen.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/6236a511-fe4d-4cd6-a538-9a9fe57edea8).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
