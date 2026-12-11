# På spåret – webbapp

En liten webbapp för att hosta På spåret med kompisar. Hosten läser frågorna själv (utanför appen); appen visar nivåerna **10 – 8 – 6 – 4 – 2**, låter varje lag låsa in **ett** svar per destination och håller koll på poängen. Bara hosten ser svaren och poängställningen.

## Kom igång (på din dator)

Kräver [Node.js](https://nodejs.org) 18 eller senare. Inga andra paket behövs.

```bash
cd pa-sparet
npm start          # eller: node server.js
```

Öppna sedan <http://localhost:3000>.

* **Testa själv:** öppna hosten i ett vanligt fönster och spelarna i privata fönster eller andra webbläsare (varje fönster med egen lagring räknas som ett eget lag).
* **Kompisar på samma wifi:** de går till `http://<din-dators-IP>:3000`. Inbjudningslänken visar adressen du själv öppnade sidan på, så öppna den via IP-adressen som host om du vill kopiera länken.
* **Kompisar över internet:** lägg upp mappen på en gratis Node-tjänst som Render, Railway eller Fly.io (startkommando `npm start`, porten läses från `PORT`), eller kör lokalt och dela med `npx localtunnel --port 3000` / `cloudflared tunnel --url http://localhost:3000`.

## Så går ett spel till

1. **Hosten** klickar *Skapa grupp* och får en kod (t.ex. `K7PQR`) och en inbjudningslänk.
2. **Spelarna** öppnar länken (eller skriver koden på startsidan) och anger lagnamn.
3. Hosten ser vilka som är med och trycker **Alla är med – starta spelet**. Efter det kan ingen fler gå med.
4. För varje destination:
   * Appen visar **10 poäng**. Hosten läser första ledtråden och trycker *Nästa nivå* för 8, 6, 4 och 2.
   * Lagen kan när som helst låsa in sitt svar. Svaret och **nivån det låstes på** sparas, och laget kan inte svara igen på den destinationen.
   * Hosten ser live vilka som låst och vad de svarat.
   * *Stäng och rätta* stänger svaren. Hosten markerar varje svar ✓ Rätt / ✗ Fel och trycker *Dela ut poäng*. Rätt svar ger poängen för nivån det låstes på.
   * *Nästa destination* startar om på 10 poäng; alla får gissa igen.
5. *Avsluta spelet* visar slutställningen för hosten.

### Timer

Under en pågående destination kan hosten starta en timer (10, 30, 60 sekunder eller valfritt). Alla ser nedräkningen. På 10, 8, 6 och 4 poäng går spelet vidare till nästa nivå när timern når noll; inget skickas in och lagen kan fortsätta skriva. På 2 poäng låses det varje lag har skrivit i svarsrutan in, även om de inte tryckt på knappen, och destinationen stängs för rättning. Lag som inte skrivit något får inget svar.

### Frågor i appen

Hosten kan klistra in ett frågedokument (i lobbyn eller under spelet under *Frågor*). Då ser spelarna ledtråden för den aktuella nivån och de tidigare ledtrådarna, men aldrig svaret. Hosten ser rätt svar, och exakt rätt stavade svar förmarkeras som rätt vid rättningen. Format som fungerar:

```
Destination 1: Paris        (eller "Svar: Paris" före eller efter ledtrådarna)
10 poäng: Första ledtråden
8p: ...
6: ...
4) ...
2 - ...
Hint: det här tas bort
```

Allt efter *Hint* eller *Note* tas bort, även raderna under fram till nästa ledtråd.

Poängställningen och tidigare destinationer syns bara i hostens vy. Spelarna ser bara sitt eget låsta svar.

## Bra att veta

* Spelet sparas i `data.json`, så en omstart av servern tappar inget. Laddar man om sidan kommer man tillbaka till samma grupp (sparas i webbläsaren), och startsidan har *Fortsätt där du var*.
* Hosten kan ta bort spelare i lobbyn och öppna en destination igen om den stängdes av misstag (innan poängen delats ut).
* Ingen inloggning: den som har hostlänken på sin enhet är host. Dela inte hostfönstret.

## Testläge (utan server)

`sim/` innehåller en testversion där hosten och flera lag visas sida vid sida i samma sida och spellogiken körs direkt i webbläsaren. Bygg den med `node tools/build-sim.js`; resultatet hamnar i `sim-build/` och kan öppnas med valfri statisk webbserver (t.ex. `npx serve sim-build`). Den använder exakt samma `public/index.html` och `public/engine.js` som den riktiga appen.

## Filer

* `server.js` – server (Node, inga beroenden). Realtid via Server-Sent Events.
* `public/engine.js` – spelreglerna och vad host respektive spelare får se. Delas av servern och testläget.
* `public/index.html` – hela gränssnittet.
* `sim/`, `tools/build-sim.js` – testläget.
