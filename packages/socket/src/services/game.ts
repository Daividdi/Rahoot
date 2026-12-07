import { Answer, Player, Quizz } from "@rahoot/common/types/game"
import { Server, Socket } from "@rahoot/common/types/game/socket"
import { Status, STATUS, StatusDataMap } from "@rahoot/common/types/game/status"
import { usernameValidator } from "@rahoot/common/validators/auth"
import Registry from "@rahoot/socket/services/registry"
import { createInviteCode, timeToPoint } from "@rahoot/socket/utils/game"
import sleep from "@rahoot/socket/utils/sleep"
import { v4 as uuid } from "uuid"

const registry = Registry.getInstance()

type QuestionHistoryEntry = {
  questionIndex: number
  question: string
  responseCounts: Record<number, number>
  answers: Array<{
    clientId: string
    pointsAwarded: number
    isCorrect: boolean
  }>
}

class Game {
  io: Server
  finished = false
  // Results are written once per game, by the server, when the podium first shows.
  resultsSaved = false
  onFinished: ((game: Game) => void) | null = null
  // Ordering of status messages, so a returning player gets the newest screen
  // (a per-player result must not win over a leaderboard broadcast after it).
  private statusSeq = 0
  private lastBroadcastSeq = 0
  private playerStatusSeq = new Map<string, number>()
  // True only while the answer timer runs; answers outside it are ignored.
  acceptingAnswers = false
  // True from the start of a round until its results are out; blocks a second "next".
  roundRunning = false

  gameId: string
  manager: {
    id: string
    clientId: string
    connected: boolean
  }
  inviteCode: string
  started: boolean
  mode: "classic" | "team"

  lastBroadcastStatus: { name: Status; data: StatusDataMap[Status] } | null =
    null
  managerStatus: { name: Status; data: StatusDataMap[Status] } | null = null
  playerStatus: Map<string, { name: Status; data: StatusDataMap[Status] }> =
    new Map()

  leaderboard: Player[]
  tempOldLeaderboard: Player[] | null

  quizz: Quizz
  players: Player[]

  round: {
    currentQuestion: number
    playersAnswers: Answer[]
    startTime: number
  }

  cooldown: {
    active: boolean
    ms: number
  }

  questionHistory: QuestionHistoryEntry[]
  cancelledQuestions: Set<number>
  reviewIndex: number

  autoPlay: boolean
  autoPlayDelay: number
  private _autoTimer: ReturnType<typeof setInterval> | null

  constructor(io: Server, socket: Socket, quizz: Quizz, mode: "classic" | "team" = "classic") {
    if (!io) {
      throw new Error("Socket server not initialized")
    }

    this.io = io
    this.gameId = uuid()
    this.manager = {
      id: "",
      clientId: "",
      connected: false,
    }
    this.inviteCode = ""
    this.started = false
    this.mode = mode

    this.lastBroadcastStatus = null
    this.managerStatus = null
    this.playerStatus = new Map()

    this.leaderboard = []
    this.tempOldLeaderboard = null

    this.players = []

    this.round = {
      playersAnswers: [],
      currentQuestion: 0,
      startTime: 0,
    }

    this.cooldown = {
      active: false,
      ms: 0,
    }

    this.questionHistory = []
    this.cancelledQuestions = new Set()
    this.reviewIndex = 0

    this.autoPlay = false
    this.autoPlayDelay = 5
    this._autoTimer = null

    const roomInvite = createInviteCode()
    this.inviteCode = roomInvite
    this.manager = {
      id: socket.id,
      clientId: socket.handshake.auth.clientId,
      connected: true,
    }
    this.quizz = quizz

    socket.join(this.gameId)
    socket.emit("manager:gameCreated", {
      gameId: this.gameId,
      inviteCode: roomInvite,
    })

    console.log(
      `New game created: ${roomInvite} subject: ${this.quizz.subject}`,
    )
  }

  // Called when the cleanup task closes a room whose host never came back.
  expire() {
    this.io.to(this.gameId).emit("game:reset", "The host left this room. Ask for the new room code.")
  }

  broadcastStatus<T extends Status>(status: T, data: StatusDataMap[T]) {
    const statusData = { name: status, data }
    this.lastBroadcastStatus = statusData
    this.lastBroadcastSeq = ++this.statusSeq
    this.io.to(this.gameId).emit("game:status", statusData)
    if (status === STATUS.FINISHED) this.saveResultsOnce()
  }

  sendStatus<T extends Status>(
    target: string,
    status: T,
    data: StatusDataMap[T],
  ) {
    const statusData = { name: status, data }

    if (this.manager.id === target) {
      this.managerStatus = statusData
    } else {
      this.playerStatus.set(target, statusData)
      this.playerStatusSeq.set(target, ++this.statusSeq)
    }

    this.io.to(target).emit("game:status", statusData)
  }

  join(socket: Socket, username: string, deviceInfo?: any, realName?: string, avatarUrl?: string, account = "") {
    const acct = account.trim().toLowerCase()
    let isAlreadyConnected = this.players.find(
      (p) => p.clientId === socket.handshake.auth.clientId,
    )
    // The same network account from another browser or PC takes its place over
    // (newest wins) instead of showing the person twice in the room.
    if (!isAlreadyConnected && acct) {
      isAlreadyConnected = this.players.find(
        (p) => (p as any).account === acct && (p.realName || "") === (realName || username),
      )
      if (isAlreadyConnected) isAlreadyConnected.clientId = socket.handshake.auth.clientId
    }

    if (isAlreadyConnected) {
      // Same browser entering the code again (reload, second tab, locked phone):
      // the newest connection takes the place over instead of being refused.
      this.takeOverPlayer(isAlreadyConnected, socket)
      if (avatarUrl) (isAlreadyConnected as any).avatarUrl = avatarUrl
      socket.emit("game:successJoin", this.gameId)
      if (this.started) socket.emit("game:status", this.statusForReturningPlayer(socket.id))
      return
    }

    const result = usernameValidator.safeParse(username)

    if (result.error) {
      socket.emit("game:errorMessage", result.error.issues[0].message)

      return
    }

    socket.join(this.gameId)

    const playerData = {
      id: socket.id,
      clientId: socket.handshake.auth.clientId,
      connected: true,
      username,
      realName: realName || username,
      avatarUrl: avatarUrl || null,
      points: 0,
      answers: [],
      deviceInfo: deviceInfo || null,
      account: acct || undefined,
    }

    this.players.push(playerData as any)

    this.io.to(this.manager.id).emit("manager:newPlayer", playerData)
    this.io.to(this.gameId).emit("game:totalPlayers", this.players.length)

    socket.emit("game:successJoin", this.gameId)

    // Someone who joins after the start lands on the current screen (the question
    // with the time left, or "waiting for the next question") instead of nothing.
    if (this.started) {
      const status = this.statusForReturningPlayer(socket.id)
      socket.emit("game:status", status.name === STATUS.WAIT || status.name === STATUS.SELECT_ANSWER
        ? status
        : { name: STATUS.WAIT, data: { text: "You're in! Waiting for the next question" } })
      console.log(`Player ${username} joined ${this.inviteCode} after the start`)
    }

    if (this.mode === "team") {
      const teamCounts = this.getTeamCounts()
      this.sendStatus(socket.id, STATUS.SELECT_TEAM, teamCounts)
    }
  }

  kickPlayer(socket: Socket, playerId: string) {
    if (this.manager.id !== socket.id) {
      return
    }

    const player = this.players.find((p) => p.id === playerId)

    if (!player) {
      return
    }

    this.players = this.players.filter((p) => p.id !== playerId)
    this.playerStatus.delete(playerId)

    this.io.in(playerId).socketsLeave(this.gameId)
    this.io
      .to(player.id)
      .emit("game:reset", "You have been kicked by the manager")
    this.io.to(this.manager.id).emit("manager:playerKicked", player.id)

    this.io.to(this.gameId).emit("game:totalPlayers", this.players.length)
  }

  reconnect(socket: Socket) {
    const { clientId } = socket.handshake.auth
    const isManager = this.manager.clientId === clientId

    if (isManager) {
      this.reconnectManager(socket)
    } else {
      this.reconnectPlayer(socket)
    }
  }

  reconnectManager(socket: Socket) {
    // The newest host page wins. A reload can reach the server before the old
    // socket's disconnect does, and refusing it used to send the host back to the
    // start screen, where they created a new room with a new code.
    if (this.manager.connected && this.manager.id !== socket.id) {
      const old = this.io.sockets.sockets.get(this.manager.id)
      if (old?.connected) {
        old.leave(this.gameId)
        old.emit("game:reset", "This room was opened in another tab")
      }
    }

    socket.join(this.gameId)
    this.manager.id = socket.id
    this.manager.connected = true

    // Before the start the host screen is the lobby: it has no WAIT screen, and
    // sending WAIT left it blank with the PIN gone.
    const status = this.managerStatus ||
      (!this.started
        ? { name: STATUS.SHOW_ROOM, data: { text: "Waiting for the players", inviteCode: this.inviteCode } }
        : this.lastBroadcastStatus || { name: STATUS.WAIT, data: { text: "Waiting for players" } })

    socket.emit("manager:successReconnect", {
      gameId: this.gameId,
      currentQuestion: {
        current: this.round.currentQuestion + 1,
        total: this.quizz.questions.length,
      },
      status,
      players: this.players,
    })
    socket.emit("game:totalPlayers", this.players.length)

    registry.reactivateGame(this.gameId)
    console.log(`Manager reconnected to game ${this.inviteCode}`)
  }

  // Moves a player to a new socket. The old socket, if still open, is told and
  // dropped from the room, so the newest page always wins.
  private takeOverPlayer(player: Player, socket: Socket) {
    const oldSocketId = player.id
    if (oldSocketId !== socket.id) {
      const old = this.io.sockets.sockets.get(oldSocketId)
      if (old?.connected) {
        old.leave(this.gameId)
        old.emit("game:reset", "You joined from another tab or device")
      }
    }
    socket.join(this.gameId)
    player.id = socket.id
    player.connected = true
    if (this.playerStatus.has(oldSocketId) && oldSocketId !== socket.id) {
      this.playerStatus.set(socket.id, this.playerStatus.get(oldSocketId)!)
      this.playerStatus.delete(oldSocketId)
      const seq = this.playerStatusSeq.get(oldSocketId)
      this.playerStatusSeq.delete(oldSocketId)
      if (seq !== undefined) this.playerStatusSeq.set(socket.id, seq)
    }
    if (!this.started) {
      this.io.to(this.manager.id).emit("manager:newPlayer", player)
      this.io.to(this.gameId).emit("game:totalPlayers", this.connectedCount())
      this.io.to(this.gameId).emit("game:roomPlayers" as any, this.players
        .filter((p) => p.connected !== false)
        .map((p) => ({ id: p.id, username: p.username, avatarUrl: (p as any).avatarUrl || null })))
    }
    return oldSocketId
  }

  // The screen a player who comes back should see: the newest of their own last
  // status and the last room-wide one. During the answer phase the timer shows
  // the time actually left; once answers are closed they wait for the results.
  private statusForReturningPlayer(socketId: string): any {
    const own = this.playerStatus.get(socketId)
    const ownSeq = this.playerStatusSeq.get(socketId) ?? -1
    const status: any = own && ownSeq > this.lastBroadcastSeq ? own : this.lastBroadcastStatus || own
    if (!status) return { name: STATUS.WAIT, data: { text: "Waiting for players" } }
    if (status.name === STATUS.SELECT_ANSWER) {
      if (!this.acceptingAnswers) {
        return { name: STATUS.WAIT, data: { text: "Waiting for the results" } }
      }
      const elapsed = (Date.now() - this.round.startTime) / 1000
      const left = Math.max(1, Math.ceil(Number(status.data?.time || 0) - elapsed))
      return { ...status, data: { ...status.data, time: left } }
    }
    return status
  }

  saveResultsOnce() {
    if (this.resultsSaved || !this.onFinished || this.questionHistory.length === 0) return
    this.resultsSaved = true
    try {
      this.onFinished(this)
    } catch (e) {
      console.error(`Saving results of ${this.inviteCode} failed:`, e)
    }
  }

  connectedCount() {
    return this.players.filter((p) => p.connected !== false).length
  }

  private reconnectPlayer(socket: Socket) {
    const { clientId } = socket.handshake.auth
    const player = this.players.find((p) => p.clientId === clientId)

    if (!player) {
      return
    }

    const oldSocketId = this.takeOverPlayer(player, socket)

    void oldSocketId
    const status = this.statusForReturningPlayer(socket.id)

    socket.emit("player:successReconnect", {
      gameId: this.gameId,
      currentQuestion: {
        current: this.round.currentQuestion + 1,
        total: this.quizz.questions.length,
      },
      status,
      player: {
        username: player.username,
        points: player.points,
      },
    })
    socket.emit("game:totalPlayers", this.players.length)
    console.log(
      `Player ${player.username} reconnected to game ${this.inviteCode}`,
    )
  }

  startCooldown(seconds: number): Promise<void> {
    if (this.cooldown.active) {
      return Promise.resolve()
    }

    this.cooldown.active = true
    let count = seconds - 1

    return new Promise<void>((resolve) => {
      const cooldownTimeout = setInterval(() => {
        if (!this.cooldown.active || count <= 0) {
          this.cooldown.active = false
          clearInterval(cooldownTimeout)
          resolve()

          return
        }

        this.io.to(this.gameId).emit("game:cooldown", count)
        count -= 1
      }, 1000)
    })
  }

  abortCooldown() {
    this.cooldown.active &&= false
  }

  async start(socket: Socket) {
    if (this.manager.id !== socket.id) {
      return
    }

    if (this.started) {
      return
    }

    this.started = true
    // Players who left the lobby and never came back are not part of the game.
    this.players = this.players.filter((p) => p.connected !== false)
    this.io.to(this.gameId).emit("game:totalPlayers", this.players.length)

    this.broadcastStatus(STATUS.SHOW_START, {
      time: 3,
      subject: this.quizz.subject,
    })

    await sleep(3)

    this.io.to(this.gameId).emit("game:startCooldown")
    await this.startCooldown(3)

    this.newRound()
  }

  async newRound() {
    const question = this.quizz.questions[this.round.currentQuestion]

    if (!this.started) {
      return
    }

    this.roundRunning = true
    this.acceptingAnswers = false
    this.round.playersAnswers = []
    this.playerStatus.clear()
    this.playerStatusSeq.clear()

    this.io.to(this.gameId).emit("game:updateQuestion", {
      current: this.round.currentQuestion + 1,
      total: this.quizz.questions.length,
    })

    this.managerStatus = null
    this.broadcastStatus(STATUS.SHOW_PREPARED, {
      totalAnswers: question.answers.length,
      questionNumber: this.round.currentQuestion + 1,
    })

    await sleep(2)

    if (!this.started) {
      return
    }

    this.broadcastStatus(STATUS.SHOW_QUESTION, {
      question: question.question,
      image: question.image,
      cooldown: question.cooldown,
    })

    await sleep(question.cooldown)

    if (!this.started) {
      return
    }

    this.round.startTime = Date.now()
    this.acceptingAnswers = true

    this.broadcastStatus(STATUS.SELECT_ANSWER, {
      question: question.question,
      answers: question.answers,
      answerImages: question.answerImages || null,
      image: question.image,
      video: question.video,
      audio: question.audio,
      time: question.time,
      totalPlayer: this.players.length,
      multipleAnswers: Array.isArray(question.solution),
    })

    await this.startCooldown(question.time)
    this.acceptingAnswers = false

    if (!this.started) {
      this.roundRunning = false
      return
    }

    try {
      this.showResults(question)
    } finally {
      this.roundRunning = false
    }
  }

  showResults(question: any) {
    const oldLeaderboard =
      this.leaderboard.length === 0
        ? this.players.map((p) => ({ ...p }))
        : this.leaderboard.map((p) => ({ ...p }))

    const totalType = this.round.playersAnswers.reduce(
      (acc: Record<number, number>, { answerId }) => {
        const ids = Array.isArray(answerId) ? answerId : [answerId]
        ids.forEach((id: number) => { acc[id] = (acc[id] || 0) + 1 })
        return acc
      },
      {},
    )

    const sortedPlayers = this.players
      .map((player) => {
        const playerAnswer = this.round.playersAnswers.find(
          (a) => a.playerId === player.clientId,
        )

        const isMultiple = Array.isArray(question.solution)
        let isCorrect: boolean
        let points: number

        let partialInfo: { got: number; total: number } | undefined
        if (playerAnswer) {
          if (isMultiple) {
            const solution = question.solution as number[]
            const selected = Array.isArray(playerAnswer.answerId) ? [...playerAnswer.answerId] : [playerAnswer.answerId as number]
            const correctSelected = selected.filter((id) => solution.includes(id)).length
            const wrongSelected = selected.filter((id) => !solution.includes(id)).length
            const ratio = Math.max(0, (correctSelected - wrongSelected) / solution.length)
            points = ratio > 0 ? Math.round(playerAnswer.points * ratio) : 0
            isCorrect = ratio === 1
            if (ratio > 0 && ratio < 1) partialInfo = { got: correctSelected, total: solution.length }
          } else {
            isCorrect = playerAnswer.answerId === question.solution
            points = isCorrect ? Math.round(playerAnswer.points) : 0
          }
        } else {
          isCorrect = false
          points = 0
        }

        player.points += points

        // Início da Injeção Analítica
        if (!player.answers) {
          player.answers = []
        }
        
        const answerText = playerAnswer
          ? Array.isArray(playerAnswer.answerId)
            ? playerAnswer.answerId.map((id: number) => question.answers[id] ?? String(id)).join(", ")
            : (question.answers[playerAnswer.answerId] ?? String(playerAnswer.answerId))
          : "Not answered"
        const correctText = Array.isArray(question.solution)
          ? (question.solution as number[]).map((s: number) => question.answers[s] ?? String(s)).join(", ")
          : (question.answers[question.solution] ?? String(question.solution))

        player.answers.push({
          questionTitle: question.question || "Question",
          // Numeric index (or -1 if unanswered) — report page uses this for bucket counts
          selectedAnswer: playerAnswer ? playerAnswer.answerId : -1,
          // Human-readable answer, for display in the report
          selectedAnswerText: answerText,
          correctAnswer: correctText,
          correctIndex: question.solution,
          isCorrect: isCorrect,
        })
        // Fim da Injeção Analítica

        return { ...player, lastCorrect: isCorrect, lastPoints: points, lastPartialInfo: partialInfo }
      })
      .sort((a, b) => b.points - a.points)

    // Store history for potential recalculation after cancellation
    this.questionHistory.push({
      questionIndex: this.round.currentQuestion,
      question: question.question,
      responseCounts: totalType,
      answers: sortedPlayers.map((player) => ({
        clientId: player.clientId,
        pointsAwarded: player.lastPoints,
        isCorrect: player.lastCorrect,
      })),
    })

    this.players = sortedPlayers;
    this.io.to(this.manager.id).emit('manager:fullReport', this.players);

    sortedPlayers.forEach((player, index) => {
      const rank = index + 1
      const aheadPlayer = sortedPlayers[index - 1]

      this.sendStatus(player.id, STATUS.SHOW_RESULT, {
        correct: player.lastPoints > 0,
        message: player.lastCorrect ? "Nice!" : player.lastPoints > 0 ? "Partial!" : "Too bad",
        points: player.lastPoints,
        myPoints: player.points,
        rank,
        aheadOfMe: aheadPlayer ? aheadPlayer.username : null,
        partial: (player as any).lastPartialInfo,
      })
    })

    this.sendStatus(this.manager.id, STATUS.SHOW_RESPONSES, {
      question: question.question,
      responses: totalType,
      correct: question.solution,
      answers: question.answers,
      answerImages: question.answerImages,
      image: question.image,
    })

    // Send correct answer to all players so they can see what was right
    this.io.to(this.gameId).emit("game:correctAnswer", {
      question: question.question,
      answers: question.answers,
      answerImages: question.answerImages,
      correct: question.solution,
    })

    this.leaderboard = sortedPlayers
    this.tempOldLeaderboard = oldLeaderboard

    this.round.playersAnswers = []

    if (this.autoPlay) {
      this._scheduleAuto("leaderboard", () => this.showLeaderboard())
    }
  }

  getTeamCounts() {
    const teamA = this.players.filter(p => p.team === "A").length
    const teamB = this.players.filter(p => p.team === "B").length
    return { teamA, teamB }
  }

  getTeamScores(): { A: number; B: number } {
    const teamA = this.players.filter(p => p.team === "A")
    const teamB = this.players.filter(p => p.team === "B")
    const avgA = teamA.length > 0 ? teamA.reduce((s, p) => s + p.points, 0) / teamA.length : 0
    const avgB = teamB.length > 0 ? teamB.reduce((s, p) => s + p.points, 0) / teamB.length : 0
    return { A: Math.round(avgA), B: Math.round(avgB) }
  }

  assignTeam(socket: Socket, team: "A" | "B") {
    const player = this.players.find(p => p.id === socket.id)
    if (!player) return
    player.team = team
    const counts = this.getTeamCounts()
    this.io.to(this.gameId).emit("game:teamUpdate", counts)
    this.io.to(this.manager.id).emit("manager:playerTeam" as any, { playerId: player.id, team })
    this.sendStatus(socket.id, STATUS.WAIT, { text: "Waiting for the game to start" })
  }

  selectAnswer(socket: Socket, answerId: number | number[]) {
    const player = this.players.find((player) => player.id === socket.id)
    const question = this.quizz.questions[this.round.currentQuestion]

    if (!player || !question || !this.acceptingAnswers) {
      return
    }

    const valid = (v: any) => Number.isInteger(v) && v >= 0 && v < question.answers.length
    if (Array.isArray(answerId) ? !answerId.length || !answerId.every(valid) : !valid(answerId)) {
      return
    }

    if (this.round.playersAnswers.find((p) => p.playerId === player.clientId)) {
      return
    }

    this.round.playersAnswers.push({
      playerId: player.clientId,
      answerId: Array.isArray(answerId) ? [...answerId] : answerId,
      points: timeToPoint(this.round.startTime, question.time),
    })

    this.sendStatus(socket.id, STATUS.WAIT, {
      text: "Waiting for the players to answer",
    })

    socket
      .to(this.gameId)
      .emit("game:playerAnswer", this.round.playersAnswers.length)

    this.io.to(this.gameId).emit("game:totalPlayers", this.players.length)

    if (this.round.playersAnswers.length >= this.connectedCount()) {
      this.abortCooldown()
    }
  }

  nextRound(socket: Socket) {
    this._clearAutoTimer()
    if (!this.started) {
      return
    }

    if (socket.id !== this.manager.id) {
      return
    }

    if (this.roundRunning) {
      return
    }

    if (!this.quizz.questions[this.round.currentQuestion + 1]) {
      return
    }

    this.round.currentQuestion += 1
    this.newRound()
  }

  abortRound(socket: Socket) {
    if (!this.started) {
      return
    }

    if (socket.id !== this.manager.id) {
      return
    }

    this.abortCooldown()
  }

  showLeaderboard() {
    this._clearAutoTimer()
    const isLastRound =
      this.round.currentQuestion + 1 === this.quizz.questions.length

    if (isLastRound) {
      this.started = false
      // started=false also means "not started yet"; this tells a finished room apart.
      this.finished = true
      this.reviewIndex = 0
      this._sendReviewQuestion()
      return
    }

    const oldLeaderboard = this.tempOldLeaderboard
      ? this.tempOldLeaderboard
      : this.leaderboard

    const teamData = this.mode === "team" ? {
      teamMode: true,
      teamScores: this.getTeamScores(),
    } : {}
    // Broadcast to the whole room so players also watch the animated
    // ranking swap after each question, not just the manager screen
    this.broadcastStatus(STATUS.SHOW_LEADERBOARD, {
      oldLeaderboard: oldLeaderboard.slice(0, 5),
      leaderboard: this.leaderboard.slice(0, 5),
      ...teamData,
    })

    this.tempOldLeaderboard = null

    if (this.autoPlay) {
      this._scheduleAuto("nextQuestion", () => this._doNextRound())
    }
  }

  cancelQuestion(socket: Socket, questionIndex: number) {
    if (socket.id !== this.manager.id) return
    if (this.questionHistory.length === 0) return

    // Toggle cancelled state
    if (this.cancelledQuestions.has(questionIndex)) {
      this.cancelledQuestions.delete(questionIndex)
    } else {
      this.cancelledQuestions.add(questionIndex)
    }

    // Recalculate all player points from history excluding cancelled questions
    this.players.forEach((player) => {
      player.points = this.questionHistory.reduce((total, qh) => {
        if (this.cancelledQuestions.has(qh.questionIndex)) return total
        const ans = qh.answers.find((a) => a.clientId === player.clientId)
        return total + (ans?.pointsAwarded || 0)
      }, 0)
    })

    // Re-sort leaderboard
    this.leaderboard = [...this.players].sort((a, b) => b.points - a.points)

    // Re-broadcast FINISHED with updated scores and question states
    this.broadcastStatus(STATUS.FINISHED, {
      subject: this.quizz.subject,
      top: this.leaderboard.slice(0, 3),
      questions: this.questionHistory.map((qh) => ({
        title: qh.question,
        cancelled: this.cancelledQuestions.has(qh.questionIndex),
      })),
    })

    console.log(
      `Question ${questionIndex + 1} ${this.cancelledQuestions.has(questionIndex) ? "cancelled" : "restored"} in game ${this.inviteCode}`,
    )
  }

  private _sendReviewQuestion() {
    const q = this.quizz.questions[this.reviewIndex]
    const history = this.questionHistory.find(h => h.questionIndex === this.reviewIndex)
    this.broadcastStatus(STATUS.REVIEW_QUESTIONS, {
      currentIndex: this.reviewIndex,
      total: this.quizz.questions.length,
      question: q.question,
      answers: q.answers,
      answerImages: q.answerImages || null,
      correct: q.solution,
      image: q.image || null,
      responses: history?.responseCounts || {},
    })

    if (this.autoPlay) {
      const isLastReview = this.reviewIndex >= this.quizz.questions.length - 1
      if (isLastReview) {
        this._scheduleAuto("endReview", () => this._doEndReview())
      } else {
        this._scheduleAuto("nextReview", () => {
          this.reviewIndex++
          this._sendReviewQuestion()
        })
      }
    }
  }

  nextReviewQuestion(socket: Socket) {
    this._clearAutoTimer()
    if (socket.id !== this.manager.id) return
    if (this.reviewIndex < this.quizz.questions.length - 1) {
      this.reviewIndex++
      this._sendReviewQuestion()
    }
  }

  prevReviewQuestion(socket: Socket) {
    this._clearAutoTimer()
    if (socket.id !== this.manager.id) return
    if (this.reviewIndex > 0) {
      this.reviewIndex--
      this._sendReviewQuestion()
    }
  }

  endReview(socket: Socket) {
    this._clearAutoTimer()
    if (socket.id !== this.manager.id) return
    this.broadcastStatus(STATUS.FINISHED, {
      subject: this.quizz.subject,
      top: this.leaderboard.slice(0, 3),
      questions: this.questionHistory.map((qh) => ({
        title: qh.question,
        cancelled: this.cancelledQuestions.has(qh.questionIndex),
      })),
      ...(this.mode === 'team' ? { teamMode: true, teamScores: this.getTeamScores() } : {}),
    })
  }

  private _clearAutoTimer() {
    if (this._autoTimer) {
      clearInterval(this._autoTimer)
      this._autoTimer = null
      this.io.to(this.gameId).emit("game:autoPlayCountdown" as any, { remaining: 0, action: null })
    }
  }

  private _scheduleAuto(action: string, fn: () => void) {
    this._clearAutoTimer()
    let count = this.autoPlayDelay
    this.io.to(this.gameId).emit("game:autoPlayCountdown" as any, { remaining: count, action })
    this._autoTimer = setInterval(() => {
      count--
      if (count <= 0) {
        this._clearAutoTimer()
        fn()
      } else {
        this.io.to(this.gameId).emit("game:autoPlayCountdown" as any, { remaining: count, action })
      }
    }, 1000)
  }

  setAutoPlay(enabled: boolean) {
    this.autoPlay = enabled
    if (!enabled) this._clearAutoTimer()
    this.io.to(this.gameId).emit("game:autoPlay" as any, { enabled })
  }

  cancelAutoPlay() {
    this._clearAutoTimer()
  }

  private _doNextRound() {
    if (!this.started) return
    if (!this.quizz.questions[this.round.currentQuestion + 1]) return
    this.round.currentQuestion += 1
    this.newRound()
  }

  private _doEndReview() {
    this.broadcastStatus(STATUS.FINISHED, {
      subject: this.quizz.subject,
      top: this.leaderboard.slice(0, 3),
      questions: this.questionHistory.map((qh) => ({
        title: qh.question,
        cancelled: this.cancelledQuestions.has(qh.questionIndex),
      })),
      ...(this.mode === 'team' ? { teamMode: true, teamScores: this.getTeamScores() } : {}),
    })
  }
}

export default Game
