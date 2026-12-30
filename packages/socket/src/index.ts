import { Server } from "@rahoot/common/types/game/socket"
import { drawSize, MAX_POOL, restoreQuestionIds, withQuestionIds } from "@rahoot/common/utils/questionDraw"
import { inviteCodeValidator } from "@rahoot/common/validators/auth"
import env from "@rahoot/socket/env"
import Config from "@rahoot/socket/services/config"
import { Database, db } from "@rahoot/socket/services/db"
import { backfillXpFromExistingSessions } from "@rahoot/socket/services/sessionRecorder"
import { backfillBadgesForAll, BADGE_CATALOG_PUBLIC } from "@rahoot/socket/services/badges"
import Game from "@rahoot/socket/services/game"
import Registry from "@rahoot/socket/services/registry"
import { withGame } from "@rahoot/socket/utils/game"
import { appendSession, getPlayerHistory, getMonthlyLeaderboard } from "@rahoot/socket/services/history"
import { recordSession } from "@rahoot/socket/services/sessionRecorder"
import { getProfile } from "@rahoot/socket/services/profile"
import { getSoloQuizFor, submitSoloAttempt, getSoloReview } from "@rahoot/socket/services/soloMode"
import { snapshotClosedWeeks, getAllLeaderboards } from "@rahoot/socket/services/leaderboards"
import { listAvatars, saveAvatarSelection } from "@rahoot/socket/services/avatars3d"
import { ldapAuthenticate, lookupDisplayNamesByAbbreviation, lookupDisplayNamesForAccounts } from "@rahoot/socket/services/ldap"
import { Server as ServerIO } from "socket.io"
import { randomUUID } from "node:crypto"
import { createRequire as _createRequire } from "module"
// Works in both ESM (dev/tsx) and CJS bundle (production)
const require = typeof __filename !== "undefined"
  ? _createRequire(__filename)
  : _createRequire(import.meta.url)

const io: Server = new ServerIO({
  cors: { origin: [env.WEB_ORIGIN] },
  // A quiz is saved as one message and carries its images. Above the 1 MB default
  // the connection just drops and the save is lost. Same limit as nginx.conf.
  maxHttpBufferSize: 50e6,
})
Config.init()
Database.init()
const _bf = backfillXpFromExistingSessions(); if (_bf.updated > 0) console.log(`[xp] backfilled ${_bf.updated} rows across ${_bf.playersTouched} players`)
const _bb = backfillBadgesForAll(); if (_bb.badgesAwarded > 0) console.log(`[badges] awarded ${_bb.badgesAwarded} badges across ${_bb.playersTouched} players (backfill)`)
const _sn = snapshotClosedWeeks(); if (_sn.weeksSnapshotted > 0) console.log(`[leaderboards] snapshotted ${_sn.weeksSnapshotted} closed weeks (${_sn.rowsInserted} rows)`)

const DISPLAY_NAME_BACKFILL_INTERVAL_MS = 24 * 60 * 60 * 1000
let displayNameBackfillRunning = false

async function backfillAccountDisplayNames(): Promise<void> {
  if (displayNameBackfillRunning) return
  displayNameBackfillRunning = true
  try {
    // Every account ever seen: the ones linked to a player row AND the ones only
    // in ldap_identities. A classic-game player is keyed by the abbreviated
    // name and often has no `players.account`, so reading players alone left
    // them out, and the report fell back to "Muhamad Muzakir" until that
    // person happened to sign in again.
    //
    // The shared-name guard is for DISPLAY, not for storage: every account has
    // exactly one full name. Applying it here made accounts that share an
    // abbreviation look missing forever, so they were refetched every day and
    // took slots in the 500-row batch from accounts that really lacked a name.
    const accounts = db().prepare(`
      SELECT account FROM (
        SELECT LOWER(p.account) AS account FROM players p
         WHERE p.account IS NOT NULL AND TRIM(p.account) <> ''
        UNION
        SELECT LOWER(i.account) FROM ldap_identities i
         WHERE i.account IS NOT NULL AND TRIM(i.account) <> ''
      ) a
      WHERE NOT EXISTS (SELECT 1 FROM account_display_names n WHERE n.account = a.account)
      ORDER BY account
      LIMIT ?
    `).all(500) as Array<{ account: string }>
    if (accounts.length === 0) return

    const names = await lookupDisplayNamesForAccounts(accounts.map(row => row.account))
    if (names.length === 0) return

    const upsert = db().prepare(`
      INSERT INTO account_display_names (account, full_name, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(account) DO UPDATE SET
        full_name = excluded.full_name,
        updated_at = excluded.updated_at
    `)
    const updatedAt = new Date().toISOString()
    let filled = 0
    for (const name of names) {
      try {
        upsert.run(name.account.toLowerCase(), name.displayName.trim(), updatedAt)
        filled++
      } catch {
        // A failed row must not prevent the remaining names from being saved.
      }
    }
    if (filled > 0) console.log(`[ldap] backfilled ${filled} account display name(s)`)
  } catch {
    console.warn("[ldap] display-name backfill skipped after a database error")
  } finally {
    displayNameBackfillRunning = false
  }
}

setImmediate(() => { void backfillAccountDisplayNames() })
setInterval(() => { void backfillAccountDisplayNames() }, DISPLAY_NAME_BACKFILL_INTERVAL_MS).unref()

let abbreviatedDisplayNameBackfillRunning = false

async function backfillAbbreviatedDisplayNames(): Promise<void> {
  if (abbreviatedDisplayNameBackfillRunning) return
  abbreviatedDisplayNameBackfillRunning = true
  try {
    // ldap_players (abbreviated names from AD logins) plus players who have games but no AD
    // account on their row (they join with their full name, e.g. through Moodle): their
    // unique AD match gives the account shown in the Excel report.
    const abbreviations = db().prepare(`
      SELECT lp.real_name AS abbrev
        FROM (
          SELECT real_name FROM ldap_players
          UNION
          SELECT p.real_name FROM players p
           WHERE (p.account IS NULL OR p.account = '')
             AND EXISTS (SELECT 1 FROM session_players sp WHERE sp.player_id = p.id)
        ) lp
       WHERE TRIM(lp.real_name) <> ''
         AND NOT EXISTS (
           SELECT 1 FROM ldap_identities i
            WHERE LOWER(i.display_name) = LOWER(lp.real_name)
         )
         AND NOT EXISTS (
           SELECT 1 FROM abbrev_display_names a
            WHERE LOWER(a.abbrev) = LOWER(lp.real_name) AND a.account IS NOT NULL
         )
       ORDER BY LOWER(lp.real_name)
       LIMIT 300
    `).all() as Array<{ abbrev: string }>
    if (abbreviations.length === 0) return

    const names = await lookupDisplayNamesByAbbreviation(abbreviations.map(row => row.abbrev))
    if (names.length === 0) return

    const upsert = db().prepare(`
      INSERT INTO abbrev_display_names (abbrev, full_name, account, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(abbrev) DO UPDATE SET
        full_name = excluded.full_name,
        account = excluded.account,
        updated_at = excluded.updated_at
    `)
    const updatedAt = new Date().toISOString()
    let filled = 0
    for (const name of names) {
      try {
        upsert.run(name.abbrev.trim().toLowerCase(), name.displayName.trim(), (name.account || "").trim().toLowerCase() || null, updatedAt)
        filled++
      } catch {
        // A failed row must not prevent the remaining names from being saved.
      }
    }
    if (filled > 0) console.log(`[ldap] backfilled ${filled} abbreviated display name(s)`)
  } catch {
    console.warn("[ldap] abbreviated display-name backfill skipped after a database error")
  } finally {
    abbreviatedDisplayNameBackfillRunning = false
  }
}

setImmediate(() => { void backfillAbbreviatedDisplayNames() })
setInterval(() => { void backfillAbbreviatedDisplayNames() }, DISPLAY_NAME_BACKFILL_INTERVAL_MS).unref()

// A player row whose abbreviated name is shared by ANOTHER account (two people
// who both abbreviate to e.g. "Muhammad Abdullah") keeps the abbreviated name:
// classic games are keyed by that name, so the row can hold both people's games
// and any single full name would credit one person with the other's play.
function displayNameForLdapPlayer(realNameSql: string): string {
  return `COALESCE((
    SELECT CASE WHEN COUNT(DISTINCT LOWER(p.account)) = 1 THEN MAX(n.full_name) END
    FROM players p
    JOIN ldap_identities i
      ON LOWER(i.account) = LOWER(p.account)
     AND LOWER(i.display_name) = LOWER(${realNameSql})
    LEFT JOIN account_display_names n ON n.account = LOWER(p.account) AND NOT EXISTS (SELECT 1 FROM ldap_identities i2 WHERE LOWER(i2.display_name) = LOWER(p.real_name) AND LOWER(i2.account) <> LOWER(p.account))
    WHERE p.real_name = ${realNameSql}
  ), (
    SELECT ab.full_name
      FROM abbrev_display_names ab
     WHERE ab.abbrev = LOWER(${realNameSql})
       AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(${realNameSql}))
  ), ${realNameSql})`
}

const registry = Registry.getInstance()

// A bad message must never take the server down: every game lives in memory.
process.on("uncaughtException", (err) => console.error("[fatal] uncaught exception:", err))
process.on("unhandledRejection", (err) => console.error("[fatal] unhandled rejection:", err))

// Browsers (clientId) that passed manager:auth in this server run. A host page that
// reloads gets a new socket without the flag; its clientId still proves the login.
const managerClients = new Set<string>()

// Manager events are gated in one place (see io.on("connection")). manager:auth
// is the login itself; manager:reconnect is matched to the game's own host clientId.
const UNGATED_MANAGER_EVENTS = new Set(["manager:auth", "manager:reconnect"])

// Quiz ids become file names: letters, digits, dot, dash, underscore only.
const SAFE_QUIZ_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/
const isSafeQuizId = (id: any) => typeof id === "string" && SAFE_QUIZ_ID.test(id) && !id.includes("..")

// Failed-password limiter, keyed by whatever the caller chooses (IP, account).
const failures = new Map<string, number[]>()
function tooManyFailures(key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const list = (failures.get(key) || []).filter((t) => now - t < windowMs)
  failures.set(key, list)
  return list.length >= max
}
function recordFailure(key: string) {
  const list = failures.get(key) || []
  list.push(Date.now())
  failures.set(key, list)
}
// The caller IP as the proxy reports it, or "" when no proxy says (e.g. the socket is
// reached through another container): then every caller would share one address, so
// per-IP limits are skipped and only per-account limits apply.
const clientIp = (socket: any): string =>
  String(socket.handshake.headers["x-real-ip"] || socket.handshake.headers["x-forwarded-for"] || "")
    .split(",")[0].trim()
// In-memory cache: gameId → last fullResults payload
const lastSessionResults = new Map<string, { quizId: string; quizTitle: string; players: any[] }>()

// Build a lightweight player list for the waiting room
const buildRoomList = (game: any) =>
  (game.players as any[])
    .filter(p => p.connected !== false)
    .map(p => ({ id: p.id, username: p.username, avatarUrl: p.avatarUrl || null }))

const port = 3001

// 60s cache for the difficult-questions analytics (expensive full scan), keyed by period filter
const difficultQuestionsCache = new Map<string, { at: number; questions: any[] }>()
// 60s cache for the full question bank (reads every quiz file); cleared when a bank quiz is saved
const questionBankCache = new Map<string, { at: number; questions: any[] }>()

// Question-bank events expose questions and answer keys, so they need a manager socket:
// one that passed manager:auth, or that sends the manager password with the request
// (covers a socket that reconnected and lost its flag).
function isManagerSocket(socket: any, args: any): boolean {
  if (socket?.data?.isManager) return true
  const cid = socket?.handshake?.auth?.clientId
  if (cid && managerClients.has(cid)) { socket.data.isManager = true; return true }
  try {
    const token = typeof args?.token === "string" ? args.token : ""
    if (token && token === Config.game().managerPassword) { socket.data.isManager = true; return true }
  } catch {}
  return false
}

// A bank question is identified by its content, not by its text alone: the same
// wording is reused across quizzes with a different image, answers or right answer
// ("Na imagem a seguir..."), and grouping by text hid those versions and built quizzes
// from whichever file happened to be read first.
function bankKey(q: any): string {
  const answers: string[] = Array.isArray(q?.answers) ? q.answers.map((a: any) => String(a)) : []
  const sol = Array.isArray(q?.solution) ? q.solution : typeof q?.solution === "number" ? [q.solution] : []
  const correct = sol.filter((i: any) => Number.isInteger(i) && i >= 0 && i < answers.length).map((i: number) => answers[i]).sort()
  const media = [q?.image, q?.video, q?.audio].map((m: any) => String(m || "")).join("|")
  const answerImages = Array.isArray(q?.answerImages) ? q.answerImages.map((m: any) => String(m || "")).join("|") : ""
  const raw = [String(q?.question || "").trim(), media, [...answers].sort().join("\u0001"), correct.join("\u0001"), answerImages].join("\u0002")
  return require("crypto").createHash("sha1").update(raw).digest("hex").slice(0, 16)
}

// Every quiz file's questions, newest file first, grouped by content.
function readBankQuestions(): Map<string, { q: any; quiz: any; quizzes: string[]; regions: string[]; cancelled: boolean }> {
  const fs = require("fs")
  const path = require("path")
  const dir = [path.join(process.cwd(), "../../config/quizz"), "/rahoot/config/quizz", "/app/config/quizz", path.join(process.cwd(), "config/quizz")]
    .find((p: string) => fs.existsSync(p)) || "/app/config/quizz"
  const files = fs.readdirSync(dir).filter((f: string) => f.endsWith(".json"))
    .map((f: string) => { try { return { f, t: fs.statSync(path.join(dir, f)).mtimeMs } } catch { return { f, t: 0 } } })
    .sort((a: any, b: any) => b.t - a.t)
  const out = new Map<string, { q: any; quiz: any; quizzes: string[]; regions: string[]; cancelled: boolean }>()
  for (const { f } of files) {
    try {
      const quiz = JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8"))
      const cancelled: any[] = Array.isArray(quiz.cancelledQuestions) ? quiz.cancelledQuestions : []
      for (const [i, q] of (quiz.questions || []).entries()) {
        if (!String(q?.question || "").trim()) continue
        const key = bankKey(q)
        const e = out.get(key) || { q, quiz, quizzes: [] as string[], regions: [] as string[], cancelled: false }
        // Cancelled in one quiz is enough: the content is the same in all of them.
        if (cancelled.includes(i)) e.cancelled = true
        const name = String(quiz.subject || "").trim()
        if (name && !e.quizzes.includes(name)) e.quizzes.push(name)
        const reg = String(quiz.region || "").trim()
        if (reg && !e.regions.includes(reg)) e.regions.push(reg)
        out.set(key, e)
      }
    } catch {}
  }
  return out
}

// "MY", "malaysia", "Malaysia (MY)" -> the label the quiz editor stores.
const QUIZ_REGIONS = ["Brazil (BR)", "Malaysia (MY)", "China (CN)", "Global (All teams)"]
function canonicalRegion(value: any): string {
  const v = String(value || "").trim().toLowerCase()
  if (!v || v === "all") return ""
  const exact = QUIZ_REGIONS.find(r => r.toLowerCase() === v)
  if (exact) return exact
  if (v === "br" || v.includes("brazil")) return "Brazil (BR)"
  if (v === "my" || v.includes("malaysia")) return "Malaysia (MY)"
  if (v === "cn" || v.includes("china")) return "China (CN)"
  if (v.includes("global")) return "Global (All teams)"
  return ""
}

console.log(`Socket server running on port ${port}`)
io.listen(Number(port))

// Writes a finished game's results: quiz file stats, history, XP, feedback backfill,
// and the full results to everyone in the room. Called once per game.
function saveGameResults(quizId: string, stats: any[], gid: string | null) {
  try {
  const fs = require("fs");
  const path = require("path");
  const dir = [path.join(process.cwd(), "../../config/quizz"), "/rahoot/config/quizz", "/app/config/quizz", path.join(process.cwd(), "config/quizz")].find((p: string) => fs.existsSync(p)) || path.join(process.cwd(), "../../config/quizz");
  let targetId = quizId || "";


      const jsonPath = path.join(dir, targetId.endsWith('.json') ? targetId : targetId + '.json');
      let saved = false;
      let quizTitle = targetId;

      if (fs.existsSync(jsonPath)) {
        const quizData = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
        quizData.lastSessionStats = stats;
        quizData.totalGamesPlayed = (quizData.totalGamesPlayed || 0) + 1;
        fs.writeFileSync(jsonPath, JSON.stringify(quizData, null, 2));
        quizTitle = quizData.subject || targetId;
        saved = true;
      } else {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          if (file.endsWith('.json')) {
            const qPath = path.join(dir, file);
            const qData = JSON.parse(fs.readFileSync(qPath, "utf-8"));
            if (qData.subject === targetId || qData.id === targetId) {
              qData.lastSessionStats = stats;
              qData.totalGamesPlayed = (qData.totalGamesPlayed || 0) + 1;
              fs.writeFileSync(qPath, JSON.stringify(qData, null, 2));
              quizTitle = qData.subject || targetId;
              saved = true;
              break;
            }
          }
        }
      }

      if (saved) {
        console.log("Stats saved for quiz: " + targetId);
        // Cache results so late-connecting players can still request them
        const payload = { quizId: targetId, quizTitle, players: stats };
        if (gid) lastSessionResults.set(gid, payload);

        // Broadcast full results to everyone in the game room
        try {
          appendSession(targetId, quizTitle, stats);
          try { const r = recordSession(targetId, quizTitle, "classic", stats); console.log("[xp] session " + r.sessionId + " awarded xp to " + r.awarded.length + " players"); } catch (xe) { console.error("recordSession error:", xe); }
        } catch (he) { console.error("appendSession error:", he); }

        if (gid) {
          io.to(gid).emit("game:fullResults" as any, payload);
          console.log("Full results broadcast to room " + gid);
        }

        // Backfill 5/5 for players who did not submit feedback
        try {
          if (gid) {
            const gid2 = gid;
            const quizId2 = targetId.replace(/\.json$/i, "");
            const insertFb = db().prepare(
              "INSERT OR IGNORE INTO quiz_feedback (quiz_id, game_id, player_client_id, player_name, rating, auto_filled) VALUES (?, ?, ?, ?, 5, 1)"
            );
            for (const player of (stats as any[])) {
              const cid = player.clientId || player.client_id || "";
              if (cid) insertFb.run(quizId2, gid2, cid, player.realName || player.username || "");
            }
            console.log("[feedback] backfill done for game " + gid2);
          }
        } catch (fbe) { console.error("Feedback backfill error:", fbe); }
      }
    } catch (err) {
      console.error("Error saving session stats:", err);
    }
}

// Browser (clientId) -> network account it signed in with during this server run.
const verifiedAccounts = new Map<string, string>()

io.on("connection", (socket) => {
  console.log(`A user connected: socketId: ${socket.id}, clientId: ${socket.handshake.auth.clientId}`)

  // One gate for every manager event (and room creation), instead of a check in
  // each handler. A refused call gets its callback answered so the page does not hang.
  socket.use((packet, next) => {
    const [event, ...args] = packet as any[]
    const gated = event === "game:create" || (String(event).startsWith("manager:") && !UNGATED_MANAGER_EVENTS.has(event))
    if (!gated || isManagerSocket(socket, args[0])) return next()
    console.warn(`[auth] refused ${event} from ${clientIp(socket) || socket.handshake.address}`)
    const cb = args.find((a) => typeof a === "function")
    if (cb) { try { cb({ ok: false, success: false, error: "Not authorized" }) } catch {} }
  })

  // Errors inside one handler are logged and contained, never fatal.
  const rawOn = socket.on.bind(socket) as any
  ;(socket as any).on = (event: string, handler: (...a: any[]) => any) =>
    rawOn(event, (...a: any[]) => {
      try {
        const r = handler(...a)
        if (r && typeof r.catch === "function") r.catch((e: any) => console.error(`[socket] ${event} failed:`, e))
      } catch (e) {
        console.error(`[socket] ${event} failed:`, e)
      }
    })

  socket.on("player:reconnect", ({ gameId }: any = {}) => {
    const game = registry.getPlayerGame(gameId, socket.handshake.auth.clientId)
    if (game) { game.reconnect(socket); return; }
    socket.emit("game:reset", "Game not found")
  })

  socket.on("manager:reconnect", ({ gameId }: any = {}) => {
    const game = registry.getManagerGame(gameId, socket.handshake.auth.clientId)
    if (game) { game.reconnect(socket); return; }
    socket.emit("game:reset", "Game expired")
  })

  socket.on("manager:auth", (password) => {
    try {
      const config = Config.game()
      const ipKey = "mgr:" + (clientIp(socket) || socket.handshake.auth.clientId || socket.id)
      if (tooManyFailures(ipKey, 10, 10 * 60_000)) {
        socket.emit("manager:errorMessage", "Too many attempts. Try again in a few minutes.")
        return
      }
      if (password !== config.managerPassword) {
        recordFailure(ipKey)
        socket.emit("manager:errorMessage", "Invalid password")
        return
      }
      ;(socket.data as any).isManager = true
      if (socket.handshake.auth.clientId) managerClients.add(socket.handshake.auth.clientId)
      socket.emit("manager:quizzList", Config.quizz())
    } catch (error) {
      console.error("Failed to read game config:", error)
      socket.emit("manager:errorMessage", "Failed to read game config")
    }
  })

  socket.on("game:create", ({ quizzId, mode = "classic" }: { quizzId: string; mode?: "classic" | "team" }) => {
    const quizzList = Config.quizz()
    const quizz = quizzList.find((q) => q.id === quizzId)
    if (!quizz) { socket.emit("game:errorMessage", "Quizz not found"); return; }
    // A double click, a second tab or a reopened start page must not open a second
    // room: the host gets their waiting room back, with its code and its players.
    const clientId = socket.handshake.auth.clientId
    const waiting = registry.getAllGames().find(
      (g) => !g.started && !g.finished && g.manager.clientId === clientId && g.quizz.id === quizzId,
    )
    if (waiting) {
      socket.emit("manager:gameCreated", { gameId: waiting.gameId, inviteCode: waiting.inviteCode })
      setTimeout(() => waiting.reconnectManager(socket), 500)
      return
    }
    const game = new Game(io, socket, quizz, mode)
    game.onFinished = (g) => saveGameResults(
      String((g.quizz as any).id),
      [...g.players].sort((a: any, b: any) => (b.points || 0) - (a.points || 0)),
      g.gameId,
    )
    registry.addGame(game)
  })

  socket.on("player:join", (inviteCode) => {
    const result = inviteCodeValidator.safeParse(inviteCode)
    if (result.error) { socket.emit("game:errorMessage", result.error.issues[0].message); return; }
    const game = registry.getGameByInviteCode(result.data as string)
    if (game?.finished) { socket.emit("game:errorMessage", "This game has already ended. Ask the host for the new code."); return; }
    if (!game) { socket.emit("game:errorMessage", "Room not found. The code may have changed: ask the host for the current code."); return; }
    socket.emit("game:successRoom", game.gameId)
  })

  socket.on("player:login", ({ gameId, data }: any) => {
    let correctedRealName = data.realName
    try {
      const fs = require("fs"); const path = require("path")
      const namesPath = require("path").join(findQuizDir(), "..", "player-names.json")
      if (fs.existsSync(namesPath)) {
        const corrections = JSON.parse(fs.readFileSync(namesPath, "utf-8"))
        const cid = socket.handshake.auth.clientId
        if (corrections[cid]) correctedRealName = corrections[cid]
      }
    } catch {}
    withGame(gameId, socket, (game) => {
      game.join(socket, data.username, data.deviceInfo, correctedRealName, data.avatarUrl, verifiedAccounts.get(socket.handshake.auth.clientId) || "")
      // If the name was corrected by the manager, tell the player's browser to update localStorage
      if (correctedRealName !== data.realName) {
        socket.emit("player:nameCorrection" as any, correctedRealName)
      }
      // Broadcast updated player list to everyone in the room (players + manager)
      setTimeout(() => {
        const list = buildRoomList(game)
        io.to(game.gameId).emit("game:roomPlayers" as any, list)
      }, 50)
    })
  })

  // Waiting-room reactions: player sends a funny emoji that broadcasts to everyone
  socket.on("player:waitingReaction", ({ gameId, emoji, label }: any) => {
    const game = registry.getGameById(gameId)
    if (!game) return
    const player = (game.players as any[]).find(p => p.id === socket.id)
    if (!player) return
    io.to(game.gameId).emit("game:waitingReaction" as any, {
      username: player.username,
      avatarUrl: player.avatarUrl || null,
      emoji,
      label,
    })
  })

  // Player requests current room list (on Wait component mount)
  socket.on("player:getRoomPlayers", ({ gameId }: any) => {
    const game = registry.getGameById(gameId)
    if (!game) return
    socket.emit("game:roomPlayers" as any, buildRoomList(game))
  })

  socket.on("manager:kickPlayer", ({ gameId, playerId }) =>
    withGame(gameId, socket, (game) => game.kickPlayer(socket, playerId)),
  )

  socket.on("manager:startGame", ({ gameId }) =>
    withGame(gameId, socket, (game) => game.start(socket)),
  )

  socket.on("player:selectedAnswer", ({ gameId, data }) =>
    withGame(gameId, socket, (game) => game.selectAnswer(socket, data?.answerKey)),
  )

  socket.on("player:joinTeam", ({ gameId, data }: any) =>
    withGame(gameId, socket, (game: any) => game.assignTeam(socket, data.team)),
  )

  socket.on("manager:abortQuiz", ({ gameId }) =>
    withGame(gameId, socket, (game) => game.abortRound(socket)),
  )

  socket.on("manager:nextQuestion", ({ gameId }) =>
    withGame(gameId, socket, (game) => game.nextRound(socket)),
  )

  socket.on("manager:showLeaderboard", ({ gameId }) =>
    withGame(gameId, socket, (game) => { if (game.manager.id === socket.id) game.showLeaderboard() }),
  )

  socket.on("manager:cancelQuestion", ({ gameId, questionIndex }: any) =>
    withGame(gameId, socket, (game: any) => game.cancelQuestion(socket, questionIndex)),
  )

  socket.on("manager:nextReviewQuestion", ({ gameId }) =>
    withGame(gameId, socket, (game: any) => game.nextReviewQuestion(socket)),
  )

  socket.on("manager:prevReviewQuestion", ({ gameId }) =>
    withGame(gameId, socket, (game: any) => game.prevReviewQuestion(socket)),
  )

  socket.on("manager:endReview", ({ gameId }) =>
    withGame(gameId, socket, (game: any) => game.endReview(socket)),
  )

  socket.on("manager:setAutoPlay", ({ gameId, enabled }: any) =>
    withGame(gameId, socket, (game: any) => { if (game.manager.id === socket.id) game.setAutoPlay(enabled) }),
  )

  socket.on("manager:cancelAutoPlay", ({ gameId }: any) =>
    withGame(gameId, socket, (game: any) => { if (game.manager.id === socket.id) game.cancelAutoPlay() }),
  )

  // Broadcast emoji reaction from a player to everyone in the game room (manager + all players)
  socket.on("player:fireReaction", ({ gameId, reactionUrl }: any) => {
    if (gameId) {
      io.to(gameId).emit("game:reaction" as any, { reactionUrl })
    }
  })

  // --- PLAYER NAME CORRECTIONS ---
  socket.on("manager:getPlayerNames", (callback: any) => {
    try {
      const fs = require("fs")
      const namesPath = require("path").join(findQuizDir(), "..", "player-names.json")
      callback(fs.existsSync(namesPath) ? JSON.parse(fs.readFileSync(namesPath, "utf-8")) : {})
    } catch { callback({}) }
  })



  // ── Solo + Combined DB report for manager analytics ──────────────────────
  // Accepts an optional { from, to } ISO date range so the dashboard period
  // filter applies to real session/attempt dates (not quiz last-played).
  // Revisao de uma tentativa, pedida pelo proprio jogador. O servidor confere
  // o dono e aplica a politica do quiz antes de responder — ver getSoloReview.
  socket.on("player:getSoloReview" as any, (args: any, callback?: any) => {
    try {
      const r = getSoloReview(String(args?.sessionId || ""), String(args?.realName || ""))
      if (typeof callback === "function") callback(r)
      else socket.emit("player:soloReview" as any, r)
    } catch (e: any) {
      const err = { ok: false, reason: "not_found" }
      if (typeof callback === "function") callback(err)
      else socket.emit("player:soloReview" as any, err)
    }
  })

  // Exportacao por PERGUNTA, para o treinador. O relatorio que ja existia
  // agrega por pessoa e por quiz, o que responde "quem foi bem"; esta responde
  // "qual pergunta o time erra", que e a que muda o treinamento.
  socket.on("manager:getSoloAnswers" as any, (args: any, callback?: any) => {
    try {
      const quizId = String(args?.quizId || "")
      const linhas = db()
        .prepare(
          `SELECT s.quiz_id AS quizId, s.quiz_title AS quizTitle, s.started_at AS startedAt,
                  COALESCE(n.full_name, ab.full_name, p.real_name) AS player, sp.answers_json AS answersJson
             FROM sessions s
             JOIN session_players sp ON sp.session_id = s.id
             JOIN players p ON p.id = sp.player_id
             LEFT JOIN account_display_names n ON n.account = LOWER(p.account) AND NOT EXISTS (SELECT 1 FROM ldap_identities i2 WHERE LOWER(i2.display_name) = LOWER(p.real_name) AND LOWER(i2.account) <> LOWER(p.account))
             LEFT JOIN abbrev_display_names ab ON ab.abbrev = LOWER(p.real_name) AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(p.real_name))
            WHERE s.mode = 'solo' ${quizId ? "AND s.quiz_id = ?" : ""}
            ORDER BY s.started_at DESC`
        )
        .all(...(quizId ? [quizId] : [])) as any[]

      const saida: any[] = []
      for (const l of linhas) {
        let itens: any[] = []
        try { itens = JSON.parse(l.answersJson || "[]") } catch { itens = [] }
        itens.forEach((a: any, i: number) => {
          saida.push({
            quiz: l.quizTitle,
            player: l.player,
            when: l.startedAt,
            question_no: (typeof a.questionIndex === "number" ? a.questionIndex : i) + 1,
            question: a.questionTitle ?? "",
            answered: a.selectedAnswer ?? "",
            correct_answer: a.correctAnswer ?? "",
            result: a.isCorrect ? "correct" : "wrong",
          })
        })
      }
      const r = { ok: true, rows: saida }
      if (typeof callback === "function") callback(r)
      else socket.emit("manager:soloAnswers" as any, r)
    } catch (e: any) {
      const err = { ok: false, rows: [] }
      if (typeof callback === "function") callback(err)
      else socket.emit("manager:soloAnswers" as any, err)
    }
  })

  socket.on("manager:getSoloReport", (args: any, callback?: any) => {
    if (typeof args === "function") { callback = args; args = {} }
    if (typeof callback !== "function") return
    try {
      const d = db()
      const from = typeof args?.from === "string" ? args.from : null
      const to   = typeof args?.to   === "string" ? args.to   : null

      // Range clauses for solo_attempts (sa.ended_at) and sessions (s.ended_at)
      let saRange = ""; let sRange = ""; const rp: string[] = []
      if (from) { saRange += " AND sa.ended_at >= ?"; sRange += " AND s.ended_at >= ?"; rp.push(from) }
      if (to)   { saRange += " AND sa.ended_at < ?";  sRange += " AND s.ended_at < ?";  rp.push(to) }

      // Per-quiz aggregate (solo only) — all players, no ldap filter
      const quizStats = d.prepare(`
        SELECT sa.quiz_id,
          COALESCE(
            (SELECT quiz_title FROM sessions WHERE quiz_id = sa.quiz_id AND mode = 'solo' LIMIT 1),
            sa.quiz_id
          ) AS quiz_title,
          COUNT(*) AS total_attempts,
          COUNT(DISTINCT sa.player_id) AS unique_players,
          ROUND(100.0 * SUM(sa.correct) / MAX(1, SUM(sa.correct + sa.incorrect + sa.unanswered))) AS avg_accuracy,
          MAX(sa.points) AS best_score,
          MAX(sa.ended_at) AS last_played
        FROM solo_attempts sa
        JOIN players p ON p.id = sa.player_id
        WHERE 1=1${saRange}
        GROUP BY sa.quiz_id
        ORDER BY total_attempts DESC
      `).all(...rp)

      // Per-player aggregate (solo only) — all players
      const playerStats = d.prepare(`
        SELECT p.real_name,
          COALESCE(n.full_name, ab.full_name, p.real_name) AS display_name,
          COUNT(*) AS total_attempts,
          COUNT(DISTINCT sa.quiz_id) AS quizzes_played,
          SUM(sa.correct) AS total_correct,
          SUM(sa.incorrect + sa.unanswered) AS total_wrong,
          ROUND(100.0 * SUM(sa.correct) / MAX(1, SUM(sa.correct + sa.incorrect + sa.unanswered))) AS avg_accuracy,
          MAX(sa.points) AS best_points,
          MAX(sa.ended_at) AS last_played
        FROM solo_attempts sa
        JOIN players p ON p.id = sa.player_id
        LEFT JOIN account_display_names n ON n.account = LOWER(p.account) AND NOT EXISTS (SELECT 1 FROM ldap_identities i2 WHERE LOWER(i2.display_name) = LOWER(p.real_name) AND LOWER(i2.account) <> LOWER(p.account))
        LEFT JOIN abbrev_display_names ab ON ab.abbrev = LOWER(p.real_name) AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(p.real_name))
        WHERE 1=1${saRange}
        GROUP BY sa.player_id
        ORDER BY avg_accuracy DESC, total_correct DESC
      `).all(...rp)

      // Per-player per-quiz detail — all players
      const detail = d.prepare(`
        SELECT p.real_name, COALESCE(n.full_name, ab.full_name, p.real_name) AS display_name, sa.quiz_id,
          COALESCE(
            (SELECT quiz_title FROM sessions WHERE quiz_id = sa.quiz_id AND mode = 'solo' LIMIT 1),
            sa.quiz_id
          ) AS quiz_title,
          COUNT(*) AS attempts,
          MAX(sa.correct) AS best_correct,
          MAX(sa.points) AS best_points,
          ROUND(MAX(100.0 * sa.correct / MAX(1, sa.correct + sa.incorrect + sa.unanswered))) AS best_accuracy,
          MAX(sa.ended_at) AS last_played
        FROM solo_attempts sa
        JOIN players p ON p.id = sa.player_id
        LEFT JOIN account_display_names n ON n.account = LOWER(p.account) AND NOT EXISTS (SELECT 1 FROM ldap_identities i2 WHERE LOWER(i2.display_name) = LOWER(p.real_name) AND LOWER(i2.account) <> LOWER(p.account))
        LEFT JOIN abbrev_display_names ab ON ab.abbrev = LOWER(p.real_name) AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(p.real_name))
        WHERE 1=1${saRange}
        GROUP BY sa.player_id, sa.quiz_id
        ORDER BY p.real_name, sa.quiz_id
      `).all(...rp)

      // Per-player aggregate (team/classic only) — all players, no ldap filter
      const teamStats = d.prepare(`
        SELECT p.real_name,
          COALESCE(n.full_name, ab.full_name, p.real_name) AS display_name,
          COUNT(DISTINCT s.id) AS games_played,
          ROUND(AVG(sp.rank)) AS avg_rank,
          SUM(sp.correct) AS total_correct,
          SUM(sp.incorrect + sp.unanswered) AS total_wrong,
          ROUND(100.0 * SUM(sp.correct) / MAX(1, SUM(sp.correct + sp.incorrect + sp.unanswered))) AS avg_accuracy,
          MAX(sp.points) AS best_points,
          MAX(s.ended_at) AS last_played
        FROM session_players sp
        JOIN sessions s ON s.id = sp.session_id AND s.mode = 'classic'
        JOIN players p ON p.id = sp.player_id
        LEFT JOIN account_display_names n ON n.account = LOWER(p.account) AND NOT EXISTS (SELECT 1 FROM ldap_identities i2 WHERE LOWER(i2.display_name) = LOWER(p.real_name) AND LOWER(i2.account) <> LOWER(p.account))
        LEFT JOIN abbrev_display_names ab ON ab.abbrev = LOWER(p.real_name) AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(p.real_name))
        WHERE 1=1${sRange}
        GROUP BY sp.player_id
        ORDER BY avg_accuracy DESC
      `).all(...rp)

      // Per-quiz aggregate for team/classic games
      const teamQuizStats = d.prepare(`
        SELECT s.quiz_id, s.quiz_title,
          COUNT(DISTINCT s.id) AS total_sessions,
          COUNT(DISTINCT sp.player_id) AS unique_players,
          ROUND(100.0 * SUM(sp.correct) / MAX(1, SUM(sp.correct + sp.incorrect + sp.unanswered))) AS avg_accuracy,
          MAX(sp.points) AS best_score,
          MAX(s.ended_at) AS last_played
        FROM sessions s
        JOIN session_players sp ON sp.session_id = s.id
        WHERE s.mode = 'classic'${sRange}
        GROUP BY s.quiz_id
        ORDER BY total_sessions DESC
      `).all(...rp)

      // Per-player per-quiz detail for team games
      const teamDetail = d.prepare(`
        SELECT p.real_name, COALESCE(n.full_name, ab.full_name, p.real_name) AS display_name, s.quiz_id, s.quiz_title,
          COUNT(DISTINCT s.id) AS sessions,
          SUM(sp.correct) AS total_correct,
          MAX(sp.points) AS best_points,
          ROUND(100.0 * SUM(sp.correct) / MAX(1, SUM(sp.correct + sp.incorrect + sp.unanswered))) AS avg_accuracy,
          MIN(sp.rank) AS best_rank,
          MAX(s.ended_at) AS last_played
        FROM session_players sp
        JOIN sessions s ON sp.session_id = s.id AND s.mode = 'classic'
        JOIN players p ON p.id = sp.player_id
        LEFT JOIN account_display_names n ON n.account = LOWER(p.account) AND NOT EXISTS (SELECT 1 FROM ldap_identities i2 WHERE LOWER(i2.display_name) = LOWER(p.real_name) AND LOWER(i2.account) <> LOWER(p.account))
        LEFT JOIN abbrev_display_names ab ON ab.abbrev = LOWER(p.real_name) AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(p.real_name))
        WHERE 1=1${sRange}
        GROUP BY sp.player_id, s.quiz_id
        ORDER BY p.real_name, s.quiz_id
      `).all(...rp)

      callback({ ok: true, quizStats, playerStats, detail, teamStats, teamQuizStats, teamDetail })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // ── Participation by day — real per-session rows for a given local date ──
  socket.on("manager:getDayParticipation", (args: any, callback: any) => {
    if (typeof callback !== "function") return
    try {
      const date  = typeof args?.date  === "string" ? args.date  : null
      const month = typeof args?.month === "string" ? args.month : null
      if (!date && !month) { callback({ ok: false, error: "missing date or month" }); return }

      // `month_iso` is written by this server, whose container runs in
      // America/Sao_Paulo, so the month needs no conversion. The day filter
      // keeps using date(...,'localtime') exactly as before.
      const where = date ? "date(s.ended_at, 'localtime') = ?" : "s.month_iso = ?"
      const arg = (date || month) as string

      const rows = db().prepare(`
        SELECT p.real_name, COALESCE(n.full_name, ab.full_name, p.real_name) AS display_name, s.quiz_id, s.quiz_title,
          sp.points, sp.correct, sp.incorrect, sp.unanswered
        FROM session_players sp
        JOIN sessions s ON s.id = sp.session_id AND s.mode = 'classic'
        JOIN players p ON p.id = sp.player_id
        LEFT JOIN account_display_names n ON n.account = LOWER(p.account) AND NOT EXISTS (SELECT 1 FROM ldap_identities i2 WHERE LOWER(i2.display_name) = LOWER(p.real_name) AND LOWER(i2.account) <> LOWER(p.account))
        LEFT JOIN abbrev_display_names ab ON ab.abbrev = LOWER(p.real_name) AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(p.real_name))
        WHERE ${where}
      `).all(arg)

      const sessions = db().prepare(
        `SELECT COUNT(*) AS n FROM sessions s WHERE s.mode = 'classic' AND ${where}`
      ).get(arg) as any

      // Everyone who has ever signed in, so the screen can also show who did
      // NOT take part. Without it the list silently hides exactly the people a
      // manager is looking for.
      const rosterRows = db().prepare(`
        SELECT lp.real_name, ${displayNameForLdapPlayer("lp.real_name")} AS display_name
        FROM ldap_players lp
        ORDER BY lp.real_name
      `).all() as any[]
      const roster = rosterRows.map(row => row.real_name)
      const rosterDisplayNames = Object.fromEntries(rosterRows.map(row => [row.real_name, row.display_name]))

      // Months that actually have sessions, for the picker.
      const months = (db().prepare(
        "SELECT DISTINCT month_iso AS m FROM sessions WHERE mode = 'classic' ORDER BY m DESC"
      ).all() as any[]).map(x => x.m)

      callback({ ok: true, rows, sessions: sessions?.n ?? 0, roster, rosterDisplayNames, months })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // ── Real session list for the Activity view (optional date range) ────────
  socket.on("manager:getSessionsList", (args: any, callback: any) => {
    if (typeof callback !== "function") return
    try {
      const from = typeof args?.from === "string" ? args.from : null
      const to   = typeof args?.to   === "string" ? args.to   : null
      let range = ""; const rp: string[] = []
      if (from) { range += " AND s.ended_at >= ?"; rp.push(from) }
      if (to)   { range += " AND s.ended_at < ?";  rp.push(to) }
      const rows = db().prepare(`
        SELECT s.id AS session_id, s.quiz_id, s.quiz_title, s.ended_at,
          COUNT(sp.id) AS player_count,
          SUM(sp.correct) AS total_correct,
          SUM(sp.correct + sp.incorrect + sp.unanswered) AS total_answers
        FROM sessions s
        JOIN session_players sp ON sp.session_id = s.id
        WHERE s.mode = 'classic'${range}
        GROUP BY s.id
        ORDER BY s.ended_at DESC
        LIMIT 50
      `).all(...rp)
      callback({ ok: true, rows })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // ── Daily activity aggregates + range summary (Overview KPIs/trend) ──────
  socket.on("manager:getActivityTrend", (args: any, callback: any) => {
    if (typeof callback !== "function") return
    try {
      const from = typeof args?.from === "string" ? args.from : null
      const to   = typeof args?.to   === "string" ? args.to   : null
      let range = ""; const rp: string[] = []
      if (from) { range += " AND s.ended_at >= ?"; rp.push(from) }
      if (to)   { range += " AND s.ended_at < ?";  rp.push(to) }
      const d = db()
      const days = d.prepare(`
        SELECT date(s.ended_at, 'localtime') AS day,
          COUNT(DISTINCT s.id) AS sessions,
          COUNT(sp.id) AS participations,
          COUNT(DISTINCT sp.player_id) AS players,
          SUM(sp.correct) AS correct,
          SUM(sp.correct + sp.incorrect + sp.unanswered) AS total
        FROM sessions s
        JOIN session_players sp ON sp.session_id = s.id
        WHERE s.mode = 'classic'${range}
        GROUP BY day
        ORDER BY day
      `).all(...rp)
      const summary = d.prepare(`
        SELECT COUNT(DISTINCT s.id) AS sessions,
          COUNT(sp.id) AS participations,
          COUNT(DISTINCT sp.player_id) AS unique_players,
          SUM(sp.correct) AS correct,
          SUM(sp.correct + sp.incorrect + sp.unanswered) AS total
        FROM sessions s
        JOIN session_players sp ON sp.session_id = s.id
        WHERE s.mode = 'classic'${range}
      `).get(...rp)
      callback({ ok: true, days, summary })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // ── Weekly engagement — active players per ISO week + retention ──────────
  socket.on("manager:getEngagement", (callback: any) => {
    if (typeof callback !== "function") return
    try {
      const pairs = db().prepare(`
        SELECT DISTINCT s.week_iso AS week, sp.player_id AS pid
        FROM sessions s
        JOIN session_players sp ON sp.session_id = s.id
        WHERE s.mode = 'classic'
      `).all() as any[]
      const byWeek = new Map<string, Set<string>>()
      for (const r of pairs) {
        if (!byWeek.has(r.week)) byWeek.set(r.week, new Set())
        byWeek.get(r.week)!.add(r.pid)
      }
      const weeks = [...byWeek.keys()].sort()
      const result = weeks.map((w, i) => {
        const cur = byWeek.get(w)!
        const prev = i > 0 ? byWeek.get(weeks[i - 1])! : null
        let retained = 0
        if (prev) for (const p of cur) if (prev.has(p)) retained++
        return { week: w, active: cur.size, retention: prev && prev.size > 0 ? Math.round((retained / prev.size) * 100) : null }
      })
      callback({ ok: true, weeks: result.slice(-12) })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // ── Per-player accuracy/points evolution (recent sessions, both modes) ───
  socket.on("manager:getPlayerTrend", (args: any, callback: any) => {
    if (typeof callback !== "function") return
    try {
      const name = typeof args?.name === "string" ? args.name : null
      if (!name) { callback({ ok: false, error: "missing name" }); return }
      const d = db()
      const classic = d.prepare(`
        SELECT s.ended_at, sp.points, sp.correct,
          (sp.correct + sp.incorrect + sp.unanswered) AS total
        FROM session_players sp
        JOIN sessions s ON s.id = sp.session_id AND s.mode = 'classic'
        JOIN players p ON p.id = sp.player_id
        WHERE p.real_name = ?
        ORDER BY s.ended_at DESC
        LIMIT 20
      `).all(name) as any[]
      const solo = d.prepare(`
        SELECT sa.ended_at, sa.points, sa.correct,
          (sa.correct + sa.incorrect + sa.unanswered) AS total
        FROM solo_attempts sa
        JOIN players p ON p.id = sa.player_id
        WHERE p.real_name = ?
        ORDER BY sa.ended_at DESC
        LIMIT 20
      `).all(name) as any[]
      callback({ ok: true, classic: classic.reverse(), solo: solo.reverse() })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // ── LDAP-known players with no activity in the period ────────────────────
  socket.on("manager:getNonParticipants", (args: any, callback: any) => {
    if (typeof callback !== "function") return
    try {
      const from = typeof args?.from === "string" ? args.from : null
      const to   = typeof args?.to   === "string" ? args.to   : null
      let cRange = ""; let sRange = ""; const rp: string[] = []
      if (from) { cRange += " AND s.ended_at >= ?"; rp.push(from) }
      if (to)   { cRange += " AND s.ended_at < ?";  rp.push(to) }
      if (from) { sRange += " AND sa.ended_at >= ?"; rp.push(from) }
      if (to)   { sRange += " AND sa.ended_at < ?";  rp.push(to) }
      const rows = db().prepare(`
        SELECT lp.real_name,
          ${displayNameForLdapPlayer("lp.real_name")} AS display_name,
          (SELECT MAX(s2.ended_at) FROM session_players sp2
             JOIN sessions s2 ON s2.id = sp2.session_id
             JOIN players p2 ON p2.id = sp2.player_id
           WHERE p2.real_name = lp.real_name) AS last_classic,
          (SELECT MAX(sa2.ended_at) FROM solo_attempts sa2
             JOIN players p3 ON p3.id = sa2.player_id
           WHERE p3.real_name = lp.real_name) AS last_solo
        FROM ldap_players lp
        WHERE NOT EXISTS (
          SELECT 1 FROM session_players sp
            JOIN sessions s ON s.id = sp.session_id AND s.mode = 'classic'
            JOIN players p ON p.id = sp.player_id
          WHERE p.real_name = lp.real_name${cRange}
        ) AND NOT EXISTS (
          SELECT 1 FROM solo_attempts sa
            JOIN players p ON p.id = sa.player_id
          WHERE p.real_name = lp.real_name${sRange}
        )
        ORDER BY lp.real_name
      `).all(...rp)
      callback({ ok: true, rows })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // Player asks on mount: "do I have an AKA?" — returns corrected name or null
  socket.on("player:checkName", (callback: any) => {
    try {
      const cid = socket.handshake.auth.clientId
      if (!cid) { callback(null); return }
      const fs = require("fs")
      const namesPath = require("path").join(findQuizDir(), "..", "player-names.json")
      if (fs.existsSync(namesPath)) {
        const corrections = JSON.parse(fs.readFileSync(namesPath, "utf-8"))
        callback(corrections[cid] || null)
      } else { callback(null) }
    } catch { callback(null) }
  })

  socket.on("manager:updatePlayerName", ({ clientId, correctedName }: any) => {
    try {
      const fs = require("fs")
      const namesPath = require("path").join(findQuizDir(), "..", "player-names.json")
      const map = fs.existsSync(namesPath) ? JSON.parse(fs.readFileSync(namesPath, "utf-8")) : {}
      if (correctedName && correctedName.trim()) { map[clientId] = correctedName.trim() }
      else { delete map[clientId] }
      fs.writeFileSync(namesPath, JSON.stringify(map, null, 2))
      // Also update the SQLite players table so rankings and history use the corrected name
      if (correctedName && correctedName.trim()) {
        try {
          db().prepare("UPDATE players SET real_name = ? WHERE client_id = ?").run(correctedName.trim(), clientId)
        } catch {}
      }
      // Push corrected name to the player's browser in real-time if they are connected
      try {
        for (const [, s] of (io as any).sockets.sockets) {
          if ((s as any).handshake?.auth?.clientId === clientId) {
            s.emit("player:nameCorrection", correctedName && correctedName.trim() ? correctedName.trim() : null)
          }
        }
      } catch {}
    } catch (err) { console.error("Error updating player name:", err) }
  })

  // --- TOGGLE CANCELLED QUESTION IN QUIZ JSON ---
  socket.on("manager:toggleCancelledQuestion", ({ quizId, questionIndex }: any) => {
    try {
      const fs = require("fs")
      const dir = findQuizDir()
      const jsonPath = require("path").join(dir, quizId.endsWith(".json") ? quizId : quizId + ".json")
      if (!fs.existsSync(jsonPath)) return
      const quiz = JSON.parse(fs.readFileSync(jsonPath, "utf-8"))
      if (!quiz.cancelledQuestions) quiz.cancelledQuestions = []
      const idx = quiz.cancelledQuestions.indexOf(questionIndex)
      if (idx >= 0) quiz.cancelledQuestions.splice(idx, 1)
      else quiz.cancelledQuestions.push(questionIndex)
      fs.writeFileSync(jsonPath, JSON.stringify(quiz, null, 2))
      questionBankCache.clear()
      socket.emit("manager:quizzList", Config.quizz())
    } catch (err) { console.error("Error toggling cancelled question:", err) }
  })

  // --- START CMS & UPLOAD SYSTEM ---
  const findQuizDir = () => {
    const fs = require("fs");
    const path = require("path");
    const possiblePaths = [
      path.join(process.cwd(), "../../config/quizz"),
      "/rahoot/config/quizz",
      "/app/config/quizz",
      path.join(process.cwd(), "config/quizz")
    ];
    return possiblePaths.find((p: string) => fs.existsSync(p)) || possiblePaths[0];
  };

  socket.on("manager:uploadImage", ({ fileName, fileBuffer }: any, callback: any) => {
    const fs = require('fs');
    const path = require('path');
    try {
      const uploadDir = path.join(process.cwd(), "../web/public/uploads");
      if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
      const fileExt = String(path.extname(String(fileName || ""))).toLowerCase();
      if (![".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp3", ".mp4", ".webm", ".ogg", ".wav"].includes(fileExt)) {
        callback({ success: false, error: "File type not allowed" });
        return;
      }
      const safeName = "img-" + Date.now() + fileExt;
      const filePath = path.join(uploadDir, safeName);
      fs.writeFileSync(filePath, fileBuffer);
      callback({ success: true, url: "/uploads/" + safeName });
    } catch (err: any) {
      callback({ success: false, error: String(err) });
    }
  });

  socket.on("manager:createQuiz", (newQuiz: any, callback?: any) => {
    const reply = (result: any) => { if (typeof callback === "function") callback(result) }
    try {
      const fs = require("fs");
      const path = require("path");
      const dir = findQuizDir();
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const safeName = newQuiz.id || (String(newQuiz.subject || "quiz").toLowerCase().replace(/[^a-z0-9]/g, '-') + "-" + Date.now() + ".json");
      if (!isSafeQuizId(safeName)) { console.warn("[quiz] refused unsafe id"); reply({ ok: false }); return; }
      const filePath = path.join(dir, safeName.endsWith('.json') ? safeName : safeName + '.json');
      // Editing an existing quiz reuses this same event, and the editor's
      // client-side copy can go stale (e.g. someone runs the quiz while the
      // manager still has the editor open) — the game-end handler writes
      // results straight to disk without refreshing the manager's quiz list.
      // Always keep whatever is on disk for result fields so an edit save
      // can never erase results a session just recorded.
      if (fs.existsSync(filePath)) {
        try {
          const onDisk = JSON.parse(fs.readFileSync(filePath, "utf-8"));
          for (const k of ["lastSessionStats", "totalGamesPlayed", "cancelledQuestions"]) {
            if (onDisk[k] !== undefined) newQuiz[k] = onDisk[k];
          }
          // The editor sends `draw` only when the manager changed it, so an old
          // copy of the quiz never removes the personal test someone else set.
          if (onDisk.solo?.draw && newQuiz.solo?.draw === undefined) {
            newQuiz.solo = { ...newQuiz.solo, draw: onDisk.solo.draw };
          }
          const saved: any[] = Array.isArray(onDisk.questions) ? onDisk.questions : [];
          if (Array.isArray(newQuiz.questions) && (newQuiz.solo?.draw || saved.some((q) => q?.qid))) {
            const savedWithIds = withQuestionIds(saved, randomUUID);
            newQuiz.questions = restoreQuestionIds(newQuiz.questions, savedWithIds);
            // Cancelled questions are positions: follow them when others are removed.
            const cancelled = (onDisk.cancelledQuestions || []).map((i: number) => savedWithIds[i]?.qid).filter(Boolean);
            newQuiz.cancelledQuestions = newQuiz.questions.flatMap((q: any, i: number) => cancelled.includes(q.qid) ? [i] : []);
          }
        } catch {}
      }
      if (drawSize(newQuiz) > 0) {
        newQuiz.questions = withQuestionIds(newQuiz.questions, randomUUID);
      }
      fs.writeFileSync(filePath, JSON.stringify(newQuiz, null, 2));
      // The editor keeps the ids, so its next save still knows each question.
      reply({ ok: true, questionIds: (newQuiz.questions || []).map((q: any) => q?.qid || "") });
    } catch (err: any) {
      console.error("Error creating quiz:", err);
      reply({ ok: false });
    }
  });

  socket.on("manager:deleteQuiz", (id: any) => {
    try {
      const fs = require("fs");
      const path = require("path");
      if (!isSafeQuizId(id)) return;
      const dir = findQuizDir();
      const jsonPath = path.join(dir, id + (id.endsWith('.json') ? '' : '.json'));
      if (fs.existsSync(jsonPath)) fs.unlinkSync(jsonPath);
    } catch (err: any) {
      console.error("Error deleting quiz:", err);
    }
  });

  socket.on("manager:updateLastPlayed", (id: any) => {
    try {
      const fs = require("fs");
      const path = require("path");
      if (!isSafeQuizId(id)) return;
      const dir = findQuizDir();
      const jsonPath = path.join(dir, id + (id.endsWith('.json') ? '' : '.json'));
      if (fs.existsSync(jsonPath)) {
        const quizData = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
        quizData.lastPlayedAt = new Intl.DateTimeFormat('pt-BR', { 
          day: '2-digit', month: '2-digit', year: 'numeric', 
          hour: '2-digit', minute: '2-digit' 
        }).format(new Date());
        fs.writeFileSync(jsonPath, JSON.stringify(quizData, null, 2));
      }
    } catch (err: any) {
      console.error("Error updating last played:", err);
    }
  });
  
  // Results are saved by the server when the podium first shows (Game.onFinished).
  // The host page still sends them; that copy is only used when the server has not
  // saved this game yet (older host page, or a game without a server record).
  socket.on("manager:saveSessionStats", ({ quizId, stats }: any) => {
    const mg = registry.getGameByManagerSocketId(socket.id)
    if (mg?.resultsSaved) {
      const cached = lastSessionResults.get(mg.gameId)
      if (cached) io.to(mg.gameId).emit("game:fullResults" as any, cached)
      return
    }
    if (mg) mg.resultsSaved = true
    saveGameResults(String(quizId || ""), Array.isArray(stats) ? stats : [], mg?.gameId || null)
  });
  // --- END CMS & UPLOAD SYSTEM ---

    // --- PLAYER HISTORY & MONTHLY LEADERBOARD ---
  socket.on("player:getHistory", ({ realName, minSessions, sortBy }: { realName: string; minSessions?: number; sortBy?: 'total' | 'average' | 'balanced' }) => {
    try {
      const history = getPlayerHistory(realName || "");
      const leaderboard = getMonthlyLeaderboard(minSessions ?? 1, sortBy ?? 'total');
      socket.emit("player:history" as any, { history, leaderboard });
    } catch (err) { console.error("History fetch error:", err); }
  });

  socket.on("player:getProfile" as any, ({ realName }: any) => {
    try {
      const profile = getProfile(realName || "");
      socket.emit("player:profile" as any, profile);
    } catch (err) { console.error("Profile fetch error:", err); }
  });

  socket.on("solo:getQuiz" as any, ({ quizId, realName, account }: any) => {
    try {
      const resp = getSoloQuizFor(String(quizId || ""), String(realName || ""), String(account || ""));
      socket.emit("solo:quiz" as any, resp);
    } catch (err) {
      console.error("solo:getQuiz error:", err);
      socket.emit("solo:quiz" as any, { ok: false, reason: "server_error" });
    }
  });

  socket.on("solo:submit" as any, (payload: any) => {
    try {
      const resp = submitSoloAttempt(payload || {});
      socket.emit("solo:result" as any, resp);
      if ((resp as any).ok) {
        console.log("[solo] " + payload.realName + " completed " + payload.quizId + " (attempt " + (resp as any).attemptNumber + "/" + (resp as any).maxAttempts + ", +" + (resp as any).xpGained + " XP)");
      }
    } catch (err) {
      console.error("solo:submit error:", err);
      socket.emit("solo:result" as any, { ok: false, reason: "server_error" });
    }
  });

  socket.on("leaderboards:get" as any, () => {
    try {
      const data = getAllLeaderboards();
      socket.emit("leaderboards:data" as any, { ok: true, data });
    } catch (err) {
      console.error("leaderboards:get error:", err);
      socket.emit("leaderboards:data" as any, { ok: false, reason: "server_error" });
    }
  });

  socket.on("avatar3d:list" as any, () => {
    try {
      const payload = listAvatars();
      socket.emit("avatar3d:catalog" as any, { ok: true, ...payload });
    } catch (err) {
      console.error("avatar3d:list error:", err);
      socket.emit("avatar3d:catalog" as any, { ok: false, reason: "server_error" });
    }
  });

  socket.on("avatar3d:save" as any, (payload: any) => {
    try {
      const resp = saveAvatarSelection(payload || {});
      socket.emit("avatar3d:saved" as any, resp);
    } catch (err) {
      console.error("avatar3d:save error:", err);
      socket.emit("avatar3d:saved" as any, { ok: false, reason: "server_error" });
    }
  });

  // Re-emit cached full results to a player who missed the initial broadcast
  socket.on("player:requestResults", ({ gameId }: any) => {
    if (!gameId) return;
    const cached = lastSessionResults.get(gameId);
    if (cached) {
      socket.emit("game:fullResults" as any, cached);
    }
  });


  socket.on("player:ldapAuth", async ({ username, password }, callback) => {
    if (typeof callback !== "function") return
    if (!username || !password) { callback({ ok: false, error: "Username and password required" }); return }
    const acctKey = "ad:" + String(username).trim().toLowerCase()
    const ip = clientIp(socket)
    const ipKey = ip ? "adip:" + ip : ""
    if (tooManyFailures(acctKey, 5, 15 * 60_000) || (ipKey && tooManyFailures(ipKey, 20, 15 * 60_000))) {
      callback({ ok: false, error: "Too many attempts. Wait 15 minutes and try again." })
      return
    }
    try {
      const result = await ldapAuthenticate(String(username).trim(), String(password))
      if (!result.ok) { recordFailure(acctKey); if (ipKey) recordFailure(ipKey) }
      if (result.ok) {
        // The account this browser proved at AD sign-in; used to recognise the
        // same person joining from a second browser (never taken from the page).
        if (socket.handshake.auth.clientId) verifiedAccounts.set(String(socket.handshake.auth.clientId), result.account.toLowerCase())
        if (result.displayName) try {
          const now = new Date().toISOString()
          db().prepare(`
            INSERT INTO account_display_names (account, full_name, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(account) DO UPDATE SET
              full_name = excluded.full_name,
              updated_at = excluded.updated_at
          `).run(result.account.toLowerCase(), result.displayName.trim(), now)
        } catch (e) { console.error("account_display_names:", e) }
        try {
          db().prepare("INSERT OR IGNORE INTO ldap_players (real_name) VALUES (?)").run(result.fullName)
        } catch {}
        try {
          // Record account -> display name. ON CONFLICT touches last_seen_at
          // only, so the first sighting of each name is preserved: that is what
          // lets a consumer order the names an account has been known by, and
          // therefore follow a person across an AD rename.
          const now = new Date().toISOString()
          db().prepare(
            `INSERT INTO ldap_identities (account, display_name, first_seen_at, last_seen_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(account, display_name) DO UPDATE SET last_seen_at = excluded.last_seen_at`
          ).run(result.account, result.fullName, now, now)
        } catch (e) { console.error("ldap_identities:", e) }
        try {
          // The player row may already exist from a classic game, where nobody
          // signs in and the row is keyed by the typed name. This is the moment
          // that row learns who it belongs to. Only fills a blank -- see
          // ensurePlayer() for why it never overwrites.
          db().prepare(
            `UPDATE players SET account = ?
              WHERE LOWER(real_name) = LOWER(?) AND (account IS NULL OR account = '')`
          ).run(result.account, result.fullName)
        } catch (e) { console.error("players.account:", e) }
      }
      callback(result)
    } catch (err) {
      callback({ ok: false, error: "Authentication error" })
    }
  })

  // ─── Feedback ────────────────────────────────────────────────────────────────
  socket.on("player:submitFeedback" as any, ({ gameId, rating }: any) => {
    try {
      if (!gameId || !rating || rating < 1 || rating > 5) return;
      const game = registry.getPlayerGame(gameId, socket.handshake.auth.clientId);
      const quizId = (game?.quizz?.id || "").replace(/\.json$/i, "");
      const player = game?.players?.find((p: any) => p.clientId === socket.handshake.auth.clientId);
      const playerName = player?.realName || player?.username || "";
      db().prepare(
        "INSERT OR REPLACE INTO quiz_feedback (quiz_id, game_id, player_client_id, player_name, rating, auto_filled) VALUES (?, ?, ?, ?, ?, 0)"
      ).run(quizId, gameId, socket.handshake.auth.clientId, playerName, Math.round(rating));
      console.log();
    } catch (err) { console.error("submitFeedback error:", err); }
  });

  socket.on("manager:getFeedbackStats" as any, ({ quizId }: any) => {
    try {
      if (!quizId) return;
      const normalizedId = String(quizId).replace(/\.json$/i, "");
      const rows = db().prepare(
        "SELECT rating, auto_filled FROM quiz_feedback WHERE quiz_id = ? OR quiz_id = ?"
      ).all(normalizedId, normalizedId + ".json") as Array<{ rating: number; auto_filled: number }>;
      const total = rows.length;
      const autoFilled = rows.filter(r => r.auto_filled === 1).length;
      const avgRating = total > 0 ? +(rows.reduce((s, r) => s + r.rating, 0) / total).toFixed(2) : 0;
      const dist = [1,2,3,4,5].map(n => ({ rating: n, count: rows.filter(r => r.rating === n).length }));
      socket.emit("manager:feedbackStats" as any, { quizId, avgRating, total, autoFilled, distribution: dist });
    } catch (err) { console.error("getFeedbackStats error:", err); }
  });

  // ── Difficult questions analytics (per-question error rates) ─────────────
  // Full-table scan + JSON.parse of every answers blob — cached for 60s so
  // repeated dashboard opens don't re-run it.
  socket.on("manager:getDifficultQuestions", (args: any, callback?: any) => {
    // Back-compat: older clients emit with the callback as the only argument
    if (typeof args === "function") { callback = args; args = {} }
    if (typeof callback !== "function") return
    const days = Number(args?.days) > 0 ? Math.floor(Number(args.days)) : 0
    const cacheKey = String(days)
    const cached = difficultQuestionsCache.get(cacheKey)
    if (cached && Date.now() - cached.at < 60_000) {
      callback({ ok: true, questions: cached.questions })
      return
    }
    try {
      const d = db()
      // ended_at is ISO 8601, so a string comparison filters by date correctly
      const dateFilter = days > 0 ? " AND s.ended_at >= ?" : ""
      const params = days > 0 ? [new Date(Date.now() - days * 86_400_000).toISOString()] : []
      const rows = d.prepare(`
        SELECT sp.answers_json, s.quiz_id, s.quiz_title, s.ended_at
        FROM session_players sp
        JOIN sessions s ON s.id = sp.session_id
        WHERE sp.answers_json IS NOT NULL${dateFilter}
      `).all(...params) as any[]

      const qmap: Record<string, { questionTitle: string; quizzes: Set<string>; timesAnswered: number; timesCorrect: number; lastAnswered: string }> = {}
      for (const row of rows) {
        try {
          const answers = JSON.parse(row.answers_json) as any[]
          for (const ans of answers) {
            const title = (ans.questionTitle || "").trim()
            if (!title) continue
            if (!qmap[title]) qmap[title] = { questionTitle: title, quizzes: new Set(), timesAnswered: 0, timesCorrect: 0, lastAnswered: "" }
            qmap[title].timesAnswered++
            if (ans.isCorrect) qmap[title].timesCorrect++
            qmap[title].quizzes.add(row.quiz_id)
            if ((row.ended_at || "") > qmap[title].lastAnswered) qmap[title].lastAnswered = row.ended_at
          }
        } catch {}
      }

      const result = Object.values(qmap)
        .filter(q => q.timesAnswered >= 2)
        .map(q => ({
          questionTitle: q.questionTitle,
          quizCount: q.quizzes.size,
          timesAnswered: q.timesAnswered,
          timesCorrect: q.timesCorrect,
          timesWrong: q.timesAnswered - q.timesCorrect,
          errorRate: Math.round((1 - q.timesCorrect / q.timesAnswered) * 100),
          lastAnswered: q.lastAnswered || null,
        }))
        .sort((a, b) => b.errorRate - a.errorRate || b.timesAnswered - a.timesAnswered)
        .slice(0, 100)

      difficultQuestionsCache.set(cacheKey, { at: Date.now(), questions: result })
      callback({ ok: true, questions: result })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // ── Question bank: EVERY question of every quiz file ────────────────────
  // The "difficult questions" list above only covers questions that were played
  // (and caps at 100), so it can't serve as a bank. This one lists all questions,
  // deduplicated by title, with play stats attached when there are any.
  socket.on("manager:getQuestionBank", (args: any, callback?: any) => {
    if (typeof callback !== "function") return
    if (!isManagerSocket(socket, args)) { callback({ ok: false, error: "Not authorized" }); return }
    try {
      const fs = require("fs")
      const path = require("path")
      const days = Number(args?.days) > 0 ? Math.floor(Number(args.days)) : 0
      const cached = questionBankCache.get(String(days))
      if (cached && Date.now() - cached.at < 60_000) { callback({ ok: true, questions: cached.questions }); return }
      const d = db()
      const dateFilter = days > 0 ? " AND s.ended_at >= ?" : ""
      const params = days > 0 ? [new Date(Date.now() - days * 86_400_000).toISOString()] : []
      const rows = d.prepare(`
        SELECT sp.answers_json, s.ended_at
        FROM session_players sp
        JOIN sessions s ON s.id = sp.session_id
        WHERE sp.answers_json IS NOT NULL${dateFilter}
      `).all(...params) as any[]
      const stats: Record<string, { n: number; ok: number; last: string }> = {}
      for (const row of rows) {
        try {
          for (const ans of (JSON.parse(row.answers_json) as any[])) {
            const t = (ans.questionTitle || "").trim()
            if (!t) continue
            const st = stats[t] || (stats[t] = { n: 0, ok: 0, last: "" })
            st.n++
            if (ans.isCorrect) st.ok++
            if ((row.ended_at || "") > st.last) st.last = row.ended_at
          }
        } catch {}
      }

      const entries = readBankQuestions()
      const versions: Record<string, number> = {}
      for (const e of entries.values()) { const t = String(e.q.question).trim(); versions[t] = (versions[t] || 0) + 1 }
      const result = [...entries.entries()].map(([key, e]) => {
        const t = String(e.q.question).trim()
        const st = stats[t]
        const answers: string[] = Array.isArray(e.q.answers) ? e.q.answers.map((x: any) => String(x)) : []
        const sol = Array.isArray(e.q.solution) ? e.q.solution : typeof e.q.solution === "number" ? [e.q.solution] : []
        return {
          key,
          questionTitle: t,
          answers,
          correct: sol.filter((i: any) => Number.isInteger(i) && i >= 0 && i < answers.length),
          // Tells the random pick whether two questions with the same text show the same picture.
          mediaKey: require("crypto").createHash("sha1").update([e.q.image, e.q.video, e.q.audio, ...(Array.isArray(e.q.answerImages) ? e.q.answerImages : [])].map((m: any, i: number) => (m ? `${i}:${m}` : "")).filter(Boolean).join("|")).digest("hex").slice(0, 12),
          hasImage: !!e.q.image, hasVideo: !!e.q.video, hasAudio: !!e.q.audio,
          versions: versions[t],
          quizzes: e.quizzes,
          regions: e.regions,
          quizCount: e.quizzes.length,
          cancelled: e.cancelled,
          // Play history is stored by question text, so versions that share a text share these numbers.
          timesAnswered: st ? st.n : 0,
          timesCorrect: st ? st.ok : 0,
          timesWrong: st ? st.n - st.ok : 0,
          errorRate: st && st.n ? Math.round((1 - st.ok / st.n) * 100) : null,
          lastAnswered: st?.last || null,
        }
      }).sort((a: any, b: any) => (b.errorRate ?? -1) - (a.errorRate ?? -1) || b.timesAnswered - a.timesAnswered || a.questionTitle.localeCompare(b.questionTitle))
      questionBankCache.set(String(days), { at: Date.now(), questions: result })
      callback({ ok: true, questions: result })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  // ── Other regions' quizzes ───────────────────────────────────────────────
  // A timer on the BR server copies each region's quiz files into
  // config/remote/<REGION>/quizz (read-only here). They are never in the live or solo
  // lists: a manager previews them and copies one into the local library first.
  const remoteRoot = () => {
    const fs = require("fs"); const path = require("path")
    const base = [path.join(process.cwd(), "../../config"), "/rahoot/config", "/app/config", path.join(process.cwd(), "config")]
      .find((p: string) => fs.existsSync(path.join(p, "quizz"))) || "/app/config"
    return path.join(base, "remote")
  }
  const remoteFile = (region: any, id: any): string | null => {
    const path = require("path")
    const r = String(region || "")
    const f = String(id || "")
    if (!/^[A-Z]{2}$/.test(r) || !/^[\w.\- ]+\.json$/.test(f) || f.includes("..")) return null
    return path.join(remoteRoot(), r, "quizz", f)
  }

  socket.on("manager:getRemoteQuizzes", (args: any, callback?: any) => {
    if (typeof callback !== "function") return
    if (!isManagerSocket(socket, args)) { callback({ ok: false, error: "Not authorized" }); return }
    try {
      const fs = require("fs"); const path = require("path")
      const root = remoteRoot()
      const regions = fs.existsSync(root) ? fs.readdirSync(root).filter((r: string) => /^[A-Z]{2}$/.test(r)) : []
      const quizzes: any[] = []
      const synced: Record<string, string | null> = {}
      for (const region of regions) {
        const dir = path.join(root, region, "quizz")
        try { synced[region] = fs.readFileSync(path.join(root, region, "SYNCED_AT"), "utf-8").trim() } catch { synced[region] = null }
        if (!fs.existsSync(dir)) continue
        for (const f of fs.readdirSync(dir).filter((x: string) => x.endsWith(".json"))) {
          try {
            const q = JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8"))
            const qs = Array.isArray(q.questions) ? q.questions : []
            quizzes.push({
              sourceRegion: region, id: f, subject: q.subject || f, createdBy: q.createdBy || "", region: q.region || "",
              category: q.category || "", createdAt: q.createdAt || "", lastPlayedAt: q.lastPlayedAt || "",
              questionCount: qs.length, mediaCount: qs.filter((x: any) => x.image || x.video || x.audio).length,
            })
          } catch {}
        }
      }
      callback({ ok: true, quizzes, synced })
    } catch (err: any) { callback({ ok: false, error: String(err) }) }
  })

  socket.on("manager:getRemoteQuiz", (args: any, callback?: any) => {
    if (typeof callback !== "function") return
    if (!isManagerSocket(socket, args)) { callback({ ok: false, error: "Not authorized" }); return }
    try {
      const fs = require("fs")
      const file = remoteFile(args?.region, args?.id)
      if (!file || !fs.existsSync(file)) { callback({ ok: false, error: "Quiz not found" }); return }
      const q = JSON.parse(fs.readFileSync(file, "utf-8"))
      callback({ ok: true, quiz: { subject: q.subject, createdBy: q.createdBy, region: q.region, questions: q.questions || [] } })
    } catch (err: any) { callback({ ok: false, error: String(err) }) }
  })

  socket.on("manager:copyRemoteQuiz", (args: any, callback?: any) => {
    if (typeof callback !== "function") return
    if (!isManagerSocket(socket, args)) { callback({ ok: false, error: "Not authorized" }); return }
    const author = String(args?.author || "").trim()
    if (!author) { callback({ ok: false, error: "Please enter your name." }); return }
    try {
      const fs = require("fs"); const path = require("path")
      const file = remoteFile(args?.region, args?.id)
      if (!file || !fs.existsSync(file)) { callback({ ok: false, error: "Quiz not found" }); return }
      const src = JSON.parse(fs.readFileSync(file, "utf-8"))
      const dir = findQuizDir()
      const slug = String(src.subject || "quiz").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "quiz"
      const id = `copy-${String(args.region).toLowerCase()}-${slug}-${Date.now()}.json`
      const now = new Date()
      const copy = {
        id,
        subject: String(src.subject || "Copied quiz"),
        createdBy: author,
        // The copy belongs to this server's region (the most common one in the library),
        // so the region filter here shows it.
        region: canonicalRegion(args?.targetRegion) || (() => {
          const tally: Record<string, number> = {}
          for (const f of fs.readdirSync(dir).filter((x: string) => x.endsWith(".json"))) {
            try { const r = JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8")).region; if (r) tally[r] = (tally[r] || 0) + 1 } catch {}
          }
          return Object.entries(tally).sort((x, y) => y[1] - x[1])[0]?.[0] || ""
        })() || "Global (All teams)",
        category: src.category || undefined,
        group: src.group || undefined,
        createdAt: now.toLocaleDateString("en-GB") + ", " + now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
        lastPlayedAt: "",
        copiedFrom: `${args.region}/${src.subject || args.id}`,
        note: `copied from ${args.region}/${src.subject || args.id}`,
        questions: (src.questions || []).map((q: any) => ({ ...q })),
        lastSessionStats: [],
      }
      fs.writeFileSync(path.join(dir, id), JSON.stringify(copy, null, 2))
      questionBankCache.clear()
      callback({ ok: true, quizId: id, quiz: copy })
    } catch (err: any) { callback({ ok: false, error: String(err) }) }
  })

  // One bank question in full (with its image), for the preview.
  socket.on("manager:getBankQuestion", (args: any, callback?: any) => {
    if (typeof callback !== "function") return
    if (!isManagerSocket(socket, args)) { callback({ ok: false, error: "Not authorized" }); return }
    try {
      const e = readBankQuestions().get(String(args?.key || ""))
      if (!e) { callback({ ok: false, error: "Question not found" }); return }
      callback({ ok: true, question: e.q, quiz: { subject: e.quiz.subject, region: e.quiz.region } })
    } catch (err: any) { callback({ ok: false, error: String(err) }) }
  })

  // ── Save question bank ─────────────────────────────────────────────────────
  socket.on("manager:saveQuestionBank", (args: any, callback: any) => {
    if (typeof callback !== "function") return
    if (!isManagerSocket(socket, args)) { callback({ ok: false, error: "Not authorized" }); return }
    const { title, questionTitles, createdBy, region, createdAt, perPerson } = args || {}
    if (!String(title || "").trim()) { callback({ ok: false, error: "Please give the quiz a name." }); return }
    if (!String(createdBy || "").trim()) { callback({ ok: false, error: "Please enter the author's name." }); return }
    try {
      const fs = require("fs")
      const path = require("path")
      const dir = findQuizDir()
      // Pick by content key (current pages); older pages send question texts.
      const entries = readBankQuestions()
      const byTitle = new Map<string, { q: any; quiz: any }>()
      for (const e of entries.values()) { const t = String(e.q.question).trim(); if (!byTitle.has(t)) byTitle.set(t, e) }
      const picked: { q: any; quiz: any }[] = Array.isArray(args?.questionKeys) && args.questionKeys.length
        ? args.questionKeys.map((k: any) => entries.get(String(k))).filter(Boolean) as any[]
        : (questionTitles || []).map((t: any) => byTitle.get(String(t || "").trim())).filter(Boolean) as any[]

      if (perPerson !== undefined) {
        if (!Number.isInteger(perPerson) || perPerson < 1 || perPerson >= picked.length) {
          callback({ ok: false, error: "Choose more questions than each person gets." })
          return
        }
        if (picked.length > MAX_POOL) {
          callback({ ok: false, error: `Use up to ${MAX_POOL} questions for a different test per person.` })
          return
        }
        const canAsk = drawSize({ questions: picked.map((e) => e.q), solo: { draw: perPerson } })
        if (canAsk < perPerson) {
          callback({ ok: false, error: `Only ${canAsk} of these questions have a right answer set.` })
          return
        }
      }

      const found: any[] = []
      // Inherit region/category/group from the source quizzes (most common value), so the
      // new quiz is not hidden by the region filter in My Quizzes.
      const tally: Record<string, Record<string, number>> = { region: {}, category: {}, group: {} }
      for (const e of picked) {
        const { qid, ...question } = e.q
        found.push(question)
        for (const f of ["region", "category", "group"]) {
          const v = e.quiz?.[f]
          if (v) tally[f][v] = (tally[f][v] || 0) + 1
        }
      }
      const top = (f: string) => Object.entries(tally[f]).sort((a, b) => b[1] - a[1])[0]?.[0]

      if (found.length === 0) { callback({ ok: false, error: "No matching questions found in quiz files" }); return }

      const bankId = `question-bank-${Date.now()}.json`
      const bankQuiz = {
        id: bankId,
        subject: String(title).trim(),
        createdBy: String(createdBy).trim(),
        region: canonicalRegion(region) || canonicalRegion(top("region")) || "Global (All teams)",
        category: top("category") || undefined,
        group: top("group") || undefined,
        // the browser's local time, in the same format the quiz editor writes
        createdAt: /^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}$/.test(String(createdAt || "")) ? String(createdAt)
          : new Date().toLocaleDateString("en-GB") + ", " + new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
        lastPlayedAt: "",
        questions: perPerson === undefined ? found : withQuestionIds(found, randomUUID),
        ...(perPerson === undefined ? {} : { solo: { draw: perPerson } }),
        lastSessionStats: [],
      }
      fs.writeFileSync(path.join(dir, bankId), JSON.stringify(bankQuiz, null, 2))
      questionBankCache.clear()
      callback({ ok: true, quizId: bankId, count: found.length, quiz: bankQuiz })
    } catch (err: any) {
      callback({ ok: false, error: String(err) })
    }
  })

  socket.on("disconnect", () => {
    console.log(`A user disconnected : ${socket.id}`)
    // A host socket can own more than one room; every one of them loses its host.
    // A room that has not started is kept, code and players included: the host gets
    // it back by reopening the page, and the cleanup task closes it after 5 minutes.
    const managerGames = registry.getAllGames().filter((g) => g.manager.id === socket.id)
    if (managerGames.length) {
      for (const managerGame of managerGames) {
        managerGame.manager.connected = false
        if (managerGame.finished) {
          // A finished room has nothing to hold: close it as before v1.61.
          // A host who left during the review still gets the results saved.
          managerGame.saveResultsOnce()
          managerGame.abortCooldown()
          io.to(managerGame.gameId).emit("game:reset", "Manager disconnected")
          registry.removeGame(managerGame.gameId)
          continue
        }
        registry.markGameAsEmpty(managerGame)
        if (!managerGame.started) console.log(`Manager left lobby ${managerGame.inviteCode}; holding the room`)
      }
      return
    }

    const game = registry.getGameByPlayerSocketId(socket.id)
    if (!game) return;
    const player = game.players.find((p) => p.id === socket.id)
    if (!player) return;

    if (!game.started) {
      // Kept in the room but hidden: a locked phone or a reload gets the same
      // place back through player:reconnect or by entering the code again.
      player.connected = false
      io.to(game.manager.id).emit("manager:removePlayer", player.id)
      io.to(game.gameId).emit("game:totalPlayers", game.players.filter((p) => p.connected !== false).length)
      io.to(game.gameId).emit("game:roomPlayers" as any, buildRoomList(game))
      console.log(`Player ${player.username} left the lobby of ${game.gameId} (held)`)
      return
    }

    player.connected = false
    io.to(game.gameId).emit("game:totalPlayers", game.players.length)
  })
})

process.on("SIGINT", () => {
  Registry.getInstance().cleanup()
  process.exit(0)
})

process.on("SIGTERM", () => {
  Registry.getInstance().cleanup()
  process.exit(0)
})
