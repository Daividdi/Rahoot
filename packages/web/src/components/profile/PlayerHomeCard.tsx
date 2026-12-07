"use client"
import StatusPanel from "@rahoot/web/components/StatusPanel"
import { abbreviateName } from "@rahoot/web/utils/abbreviateName"
import { STATUS } from "@rahoot/common/types/game/status"

import BrandLockup from "@rahoot/web/components/BrandLockup"
import Button from "@rahoot/web/components/Button"
import Input from "@rahoot/web/components/Input"
import FieldFeedback from "@rahoot/web/components/FieldFeedback"
import TierBadge from "@rahoot/web/components/profile/TierBadge"
import XpBar from "@rahoot/web/components/profile/XpBar"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useSearchParams, useRouter } from "next/navigation"
import AvatarDisplay from "@rahoot/web/components/profile/AvatarDisplay"
import Link from "next/link"
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react"
import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"

const STORAGE_KEY = "rahoot_v2_name"
const ACCOUNT_KEY = "rahoot_v2_account"
const KEEP_KEY    = "rahoot_keep_logged"
const AVATAR_KEY  = "rahoot_avatar_cfg"
const FAV_3D_KEY  = "rahoot_avatar_3d_id"

type TierId = "bronze" | "silver" | "gold" | "platinum" | "mythic"

type ProfilePayload = {
  player: {
    realName: string
    username: string
    avatarKind?: "dicebear" | "3d"
    avatar3dId?: string | null
    avatar3d?: { id: string; icon: string; vrm: string; displayName: string } | null
  } | null
  progression: {
    xp: number
    level: number
    tier: TierId
    xpIntoLevel: number
    xpNeededForNext: number
    pct: number
    longestStreak: number
    gamesPlayed: number
    perfectGames: number
    totalCorrect: number
    totalAnswered: number
  } | null
  recentSessions: Array<{
    sessionId: string
    quizId: string
    quizTitle: string
    /** "classic" | "solo" | "team" — so o solo tem revisao por pergunta. */
    mode: string
    startedAt: string
    rank: number
    points: number
    correct: number
    incorrect: number
    unanswered: number
    xpGained: number
  }>
  monthly: { rank: number | null; points: number; games: number } | null
  weekly: { rank: number | null; points: number; games: number } | null
  modeStats?: {
    classic: { games: number; points: number; correct: number; answered: number }
    solo:    { games: number; points: number; correct: number; answered: number }
    team:    { games: number; points: number; correct: number; answered: number }
  }
  badges: Array<{ id: string; label: string; description: string; emoji: string; category: string; unlockedAt: string }>
  catalog: Array<{ id: string; label: string; description: string; emoji: string; category: string }>
}

function getStoredName(): string {
  try {
    const s = sessionStorage.getItem(STORAGE_KEY)
    if (s && sessionStorage.getItem(ACCOUNT_KEY)) return s
    if (localStorage.getItem(KEEP_KEY) === "1" && localStorage.getItem(ACCOUNT_KEY)) {
      return localStorage.getItem(STORAGE_KEY) || ""
    }
    return ""
  } catch { return "" }
}
function saveStoredName(name: string, account: string, keep: boolean): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, name)
    sessionStorage.setItem(ACCOUNT_KEY, account)
    if (keep) {
      localStorage.setItem(STORAGE_KEY, name)
      localStorage.setItem(ACCOUNT_KEY, account)
      localStorage.setItem(KEEP_KEY, "1")
    } else {
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem(ACCOUNT_KEY)
      localStorage.removeItem(KEEP_KEY)
    }
  } catch {}
}
function clearStoredName(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY)
    sessionStorage.removeItem(ACCOUNT_KEY)
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(ACCOUNT_KEY)
    localStorage.removeItem(KEEP_KEY)
    localStorage.removeItem(ACCOUNT_KEY)
  } catch {}
}

type AvatarCfg = {
  seed?: string; skin?: string; hair?: string; hairColor?: string
  accessory?: string; hijabColor?: string; hijabExpr?: string; bsExpr?: string
  useAvatar?: boolean
}

const buildAvatarUrlFromCfg = (c: AvatarCfg): string => {
  if (c.useAvatar === false) return ""
  const seed = c.seed || "guest"
  const skin = c.skin || "f2d3b1"
  const hair = c.hair || "shortHair"
  const hairColor = c.hairColor || "2c1b18"
  const accessory = c.accessory || "none"
  if (accessory === "hijab") {
    const hijabColor = c.hijabColor || "1a3c5e"
    const expr = (c.hijabExpr || "smile")
    const map: Record<string, { eyes: string; mouth: string }> = {
      smile: { eyes: "happy", mouth: "smile" },
      default: { eyes: "default", mouth: "default" },
      serious: { eyes: "default", mouth: "serious" },
      wink: { eyes: "wink", mouth: "twinkle" },
      surprised: { eyes: "surprised", mouth: "disbelief" },
      shy: { eyes: "squint", mouth: "smile" },
      sad: { eyes: "cry", mouth: "sad" },
      cool: { eyes: "hearts", mouth: "twinkle" },
    }
    const e = map[expr] || map.smile
    return `/api/avatar?style=avataaars&seed=${encodeURIComponent(seed)}&skin=${skin}&hijabColor=${hijabColor}&mouth=${e.mouth}&eyes=${e.eyes}`
  }
  const bsExpr = c.bsExpr || "cheery"
  let url = `/api/avatar?style=bigSmile&seed=${encodeURIComponent(seed)}&skin=${skin}&hair=${hair}&hairColor=${hairColor}&eyes=${bsExpr}`
  if (accessory !== "none") url += `&acc=${accessory}`
  return url
}

const getStoredAvatarUrl = (): string => {
  try {
    const fav3d = localStorage.getItem(FAV_3D_KEY)
    if (fav3d) return `/api/avatar3d/r3/icons/${fav3d}.png`
    const raw = localStorage.getItem(AVATAR_KEY)
    if (!raw) return ""
    const cfg = JSON.parse(raw) as AvatarCfg
    return buildAvatarUrlFromCfg(cfg)
  } catch { return "" }
}

const PlayerHomeCard = () => {
  const { socket, isConnected } = useSocket()
  const { join, setStatus } = usePlayerStore()
  const router = useRouter()
  const pendingRoomRef = useRef<{ gameId: string; username?: string } | null>(null)
  const searchParams = useSearchParams()
  const hasAutoJoinedRef = useRef(false)

  const [storedName, setStoredName] = useState<string | null>(null)  // null = loading
  const [profile, setProfile] = useState<ProfilePayload | null>(null)
  const [profileLoading, setProfileLoading] = useState(false)

  // Revisao de uma tentativa solo. Fica no cartao mesmo, e nao numa pagina
  // propria: quem quer conferir o que errou esta olhando o proprio historico
  // naquele instante, e tirar a pessoa da tela para isso e perder o contexto.
  const [review, setReview] = useState<any>(null)
  const [reviewLoading, setReviewLoading] = useState<string | null>(null)
  const [pin, setPin] = useState(() => (searchParams.get("pin") ?? "").replace(/\D/gu, "").slice(0, 6))
  const [pinError, setPinError] = useState("")
  const [expanded, setExpanded] = useState(false)  // show recent games

  const [avatarUrl, setAvatarUrl] = useState("")
  const [ldapUser, setLdapUser]       = useState("")
  const [ldapPass, setLdapPass]       = useState("")
  const [keepLoggedIn, setKeepLoggedIn] = useState(false)
  const [authLoading, setAuthLoading] = useState(false)
  const [authError, setAuthError]     = useState("")

  // Load from localStorage on mount
  useEffect(() => {
    const n = getStoredName()
    setStoredName(n)
    setAvatarUrl(getStoredAvatarUrl())
  }, [])

  // Auto-join if ?pin=XXXXXX in URL (Moodle embed, direct link)
  useEffect(() => {
    // Wait for the sign-in: joining without a name leaves the page with nothing to show.
    const pinCode = (searchParams.get("pin") || "").replace(/\D/g, "")
    if (!isConnected || !pinCode || !storedName || hasAutoJoinedRef.current) return
    setPin(pinCode)
    socket?.emit("player:join", pinCode)
    hasAutoJoinedRef.current = true
  }, [searchParams, isConnected, socket, storedName])

  // Fetch profile when socket is connected and we have a stored name
  useEffect(() => {
    if (!socket || !isConnected || !storedName) return
    setProfileLoading(true)
    ;(socket as any).emit("player:getProfile", { realName: storedName })
  }, [socket, isConnected, storedName])

  const loginToRoom = (gameId: string, name: string) => {
    const username = abbreviateName(name)
    const data = { username, realName: name, avatarUrl: getStoredAvatarUrl(), account: (() => { try { return sessionStorage.getItem(ACCOUNT_KEY) || localStorage.getItem(ACCOUNT_KEY) || "" } catch { return "" } })() }
    pendingRoomRef.current = { gameId, username }
    socket?.emit("player:login", { gameId, data })
  }

  useEvent("game:successRoom", (gameId) => {
    const name = storedName || getStoredName()
    if (name) {
      loginToRoom(gameId, name)
    } else {
      // A direct PIN link can resolve before the player signs in.
      pendingRoomRef.current = { gameId }
    }
  })

  useEvent("game:successJoin", (gameId) => {
    const pendingRoom = pendingRoomRef.current
    if (pendingRoom?.gameId !== gameId || !pendingRoom.username) return
    pendingRoomRef.current = null
    try { sessionStorage.removeItem("rahoot_streak") } catch {}
    join(gameId, pendingRoom.username)
    setStatus(STATUS.WAIT, { text: "Waiting for the game to start..." })
    router.replace(`/game/${gameId}`)
  })

  // Custom profile handler (not in typed events yet)
  useEffect(() => {
    if (!socket) return
    const handler = (data: ProfilePayload) => {
      setProfile(data)
      setProfileLoading(false)
    }
    ;(socket as any).on("player:profile", handler)
    return () => { (socket as any).off("player:profile", handler) }
  }, [socket])

  useEvent("game:errorMessage", (message) => {
    setPinError(message.startsWith("Room not found") ? "That code didn’t match a room. Ask your host for the current PIN." : message)
    // Select the wrong code so typing the right one replaces it (a full field
    // otherwise ignores new digits and looks frozen).
    requestAnimationFrame(() => {
      const field = document.getElementById("profile-pin") as HTMLInputElement | null
      field?.focus(); field?.select()
    })
  })

  const handleJoin = useCallback(() => {
    const code = pin.trim()

    if (code.length !== 6) {
      setPinError("Enter the six digits shown on your host’s screen.")
      return
    }

    setPinError("")
    socket?.emit("player:join", code)
  }, [pin, socket])

  // ── Loading shell ─────────────────────────────────────────
  if (storedName === null) {
    return <StatusPanel compact kind="loading" title="Getting your desk ready…" className="w-full max-w-sm" />
  }

  // ── First-time user: LDAP login ───────────────────────────
  if (!storedName) {
    const handleLdapAuth = () => {
      if (!ldapUser.trim() || !ldapPass.trim()) {
        setAuthError("Enter your network username and password to continue.")
        return
      }
      if (!socket || !isConnected) { setAuthError("Not connected — please wait and try again."); return }
      setAuthLoading(true)
      setAuthError("")
      ;(socket as any).timeout(12000).emit("player:ldapAuth", { username: ldapUser.trim(), password: ldapPass },
        (err: any, result: any) => {
          setAuthLoading(false)
          if (err) { setAuthError("Request timed out. Check your connection."); return }
          if (result?.ok) {
            saveStoredName(result.fullName, result.account, keepLoggedIn)
            setStoredName(result.fullName)
            toast.success("Signed in!", { icon: "✨" })
            setAvatarUrl(getStoredAvatarUrl())
            const pendingRoom = pendingRoomRef.current
            if (pendingRoom && !pendingRoom.username) loginToRoom(pendingRoom.gameId, result.fullName)
          } else {
            setAuthError(result?.error || "Authentication failed")
            setLdapPass("")
          }
        }
      )
    }
    return (
      <form
        className="card-pop z-10 flex w-full max-w-sm flex-col gap-4 bg-white p-6"
        onSubmit={(event) => { event.preventDefault(); handleLdapAuth() }}
      >
        <div>
          <h2 className="text-xl font-extrabold text-ink">Welcome!</h2>
          <p className="text-sm text-gray-400">Sign in with your network credentials.</p>
        </div>
        <div className="flex flex-col gap-2">
          <Input
            aria-label="Network username"
            aria-describedby="home-signin-feedback"
            value={ldapUser}
            onChange={(e) => { setLdapUser(e.target.value); setAuthError("") }}
            placeholder="Username"
            autoComplete="username"
            maxLength={40}
            autoFocus
            disabled={authLoading}
          />
          <Input
            type="password"
            aria-label="Network password"
            aria-describedby="home-signin-feedback"
            aria-invalid={Boolean(authError)}
            value={ldapPass}
            onChange={(e) => { setLdapPass(e.target.value); setAuthError("") }}
            placeholder="Your network password"
            autoComplete="current-password"
            maxLength={80}
            disabled={authLoading}
          />
          <label className="flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={keepLoggedIn}
              onChange={e => setKeepLoggedIn(e.target.checked)}
              disabled={authLoading}
              className="toggle-chunky"
            />
            <span className="text-xs text-gray-500">Keep me signed in</span>
          </label>
        </div>
        <FieldFeedback id="home-signin-feedback" message={authError} />
        <Button type="submit" disabled={authLoading}>
          {authLoading ? "Signing in…" : "Continue"}
        </Button>
      </form>
    )
  }

  // ── Returning user: full profile card ─────────────────────
  const prog = profile?.progression
  const tier: TierId = (prog?.tier as TierId) || "bronze"
  const level = prog?.level ?? 1
  const xpIntoLevel = prog?.xpIntoLevel ?? 0
  const xpNeededForNext = prog?.xpNeededForNext ?? 100
  const pct = prog?.pct ?? 0
  const gamesPlayed = prog?.gamesPlayed ?? 0
  const perfectGames = prog?.perfectGames ?? 0
  const longestStreak = prog?.longestStreak ?? 0
  const accuracy = prog && prog.totalAnswered > 0
    ? Math.round((prog.totalCorrect / prog.totalAnswered) * 100)
    : 0

  const is3d = profile?.player?.avatarKind === "3d" && !!profile?.player?.avatar3dId
  const effectiveAvatarUrl = is3d
    ? (profile?.player?.avatar3d
        ? `/api/avatar3d/${profile.player.avatar3d.icon}`
        : `/api/avatar3d/r3/icons/${profile!.player!.avatar3dId}.png`)
    : avatarUrl

  const monthlyRank = profile?.monthly?.rank ?? null
  const weeklyRank = profile?.weekly?.rank ?? null

  const vrmPath = is3d ? (profile?.player?.avatar3d?.vrm ?? null) : null

  return (
    <div className="z-10 flex w-full max-w-[560px] flex-col overflow-hidden rounded-[20px] bg-white shadow-[0_20px_50px_-24px_rgba(12,34,51,.35)]">
      <header className="flex min-h-12 items-center border-b border-[#dfe7ee] px-4">
        <BrandLockup size="sm" />
      </header>
      <div
        className="relative h-[258px] shrink-0"
        style={{
          background: "radial-gradient(ellipse at 50% 50%, rgba(191,230,247,.55), transparent 58%), linear-gradient(125deg, #003f5c, #009edf)",
        }}
      >
        <div className="absolute inset-x-0 top-0 bottom-[38px]">
          <AvatarDisplay
            is3d={is3d}
            vrmPath={vrmPath}
            avatarUrl={effectiveAvatarUrl}
            name={storedName}
          />
        </div>
        <Link
          href="/avatar"
          className="absolute top-3 left-3 flex min-h-10 items-center gap-1.5 rounded-full bg-[#003f5c]/70 px-3 text-xs font-bold text-white transition-colors hover:bg-[#003f5c]"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
          </svg>
          Edit avatar
        </Link>
        <button
          onClick={() => {
            pendingRoomRef.current = null
            clearStoredName()
            setStoredName("")
            setProfile(null)
            setLdapUser("")
            setLdapPass("")
            setAuthError("")
            setKeepLoggedIn(false)
            setPin("")
            setPinError("")
          }}
          className="btn-chunky absolute top-3 right-3 min-h-10 rounded-full bg-[#003f5c]/70 px-3 text-xs font-bold text-white hover:bg-[#003f5c]"
          title="Switch user"
        >
          Not you?
        </button>
        <p className="pointer-events-none absolute inset-x-5 bottom-4 truncate text-center text-[22px] leading-tight font-black text-white">
          {abbreviateName(storedName)}
        </p>
        <div className="absolute inset-x-0 bottom-0 flex translate-y-1/2 justify-center">
          <TierBadge tier={tier} level={level} size="sm" />
        </div>
      </div>

      <div className="flex flex-col gap-3 px-5 pt-6 pb-5">
        <form onSubmit={(event) => { event.preventDefault(); handleJoin() }}>
          <div className="flex items-stretch gap-2">
            <Input
              id="profile-pin"
              onFocus={(event) => event.currentTarget.select()}
              aria-label="Game code"
              aria-describedby="profile-pin-error"
              aria-invalid={Boolean(pinError)}
              value={pin}
              onChange={(event) => {
                setPin(event.target.value.replace(/\D/gu, "").slice(0, 6))
                setPinError("")
              }}
              placeholder="123 456"
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="go"
              autoComplete="off"
              className="h-14 min-w-0 flex-1 px-2 text-center text-2xl! font-black! tracking-[0.3em] tabular-nums"
            />
            <Button type="submit" disabled={!pin} className="h-14 shrink-0 px-7 font-extrabold! disabled:opacity-50">
              Join
            </Button>
          </div>
          <FieldFeedback id="profile-pin-error" message={pinError} className="min-h-6 pt-1" />
          <div className="flex h-6 items-center justify-center gap-6 text-xs font-bold text-[#5d7182]">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
              className="hover:text-[#007ab8] hover:underline"
            >
              {expanded ? "Hide history" : "History"}
            </button>
            <Link href="/ranking" className="hover:text-[#007ab8] hover:underline">
              Rankings
            </Link>
          </div>
        </form>

        {/* Expanded recent games */}
        {expanded && profile && profile.recentSessions.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-gray-100 pt-3">
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Recent games</p>
            {profile.recentSessions.slice(0, 5).map(s => {
              const isSolo = s.mode === "solo"
              const linha = (
                <>
                  <span className="shrink-0 text-[10px] text-gray-400">{isSolo ? "solo" : `#${s.rank}`}</span>
                  <span className="flex-1 truncate text-left text-xs font-semibold text-gray-700">{s.quizTitle}</span>
                  {isSolo && <span className="shrink-0 text-[10px] font-semibold text-primary">Review</span>}
                  <span className="shrink-0 text-[10px] font-bold text-primary">+{s.xpGained} XP</span>
                  <span className="shrink-0 text-[10px] text-gray-400">{new Date(s.startedAt).toLocaleDateString("en-US")}</span>
                </>
              )
              if (!isSolo) {
                return <div key={s.sessionId} className="flex items-center gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5">{linha}</div>
              }
              return (
                <button
                  key={s.sessionId}
                  onClick={() => {
                    if (review?.sessionId === s.sessionId) { setReview(null); return }
                    setReviewLoading(s.sessionId)
                    ;(socket as any)?.timeout(12000).emit(
                      "player:getSoloReview",
                      { sessionId: s.sessionId, realName: profile.player?.realName },
                      (err: any, r: any) => {
                        setReviewLoading(null)
                        if (err || !r?.ok) { setReview({ sessionId: s.sessionId, erro: true }); return }
                        setReview({ ...r, sessionId: s.sessionId })
                      },
                    )
                  }}
                  className="btn-chunky flex items-center gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5 hover:bg-gray-100"
                >
                  {reviewLoading === s.sessionId
                    ? <span className="flex-1 text-left text-xs text-gray-400">Loading…</span>
                    : linha}
                </button>
              )
            })}

            {review && (
              <div className="mt-1 rounded-xl bg-white p-3 ring-1 ring-gray-100">
                {review.erro ? (
                  <p className="text-center text-xs text-gray-400">Could not load this attempt.</p>
                ) : (
                  <>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-bold text-gray-700">{review.quizTitle}</p>
                      <span className="shrink-0 text-[10px] text-gray-400">
                        {review.correct}/{review.items.length} correct · try {review.attemptsUsed} of {review.maxAttempts}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {review.items.map((it: any) => (
                        <div key={it.questionIndex} className="rounded-lg bg-gray-50 px-2.5 py-1.5">
                          <div className="flex items-start gap-2">
                            <span className={`shrink-0 text-[11px] font-bold ${it.isCorrect ? "text-green-600" : "text-answer-red"}`}>
                              {it.isCorrect ? "✓" : "✗"}
                            </span>
                            <span className="flex-1 text-[11px] font-semibold text-gray-700">{it.questionTitle}</span>
                          </div>
                          <div className="mt-0.5 pl-5 text-[10px] text-gray-500">
                            You answered: <span className="font-semibold text-gray-700">{it.selectedAnswer}</span>
                            {!it.isCorrect && it.correctAnswer && (
                              <> · Correct: <span className="font-semibold text-green-700">{it.correctAnswer}</span></>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    {/* Sem o gabarito, a tela diz POR QUE — senao parece defeito. */}
                    {!review.showsKey && (
                      <p className="mt-2 text-center text-[10px] text-gray-400">
                        {review.policy === "never"
                          ? "Correct answers are not shown for this quiz."
                          : `Correct answers appear after your last try (${review.attemptsUsed} of ${review.maxAttempts} used).`}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {expanded && profile && profile.recentSessions.length === 0 && (
          <p className="text-center text-xs text-gray-400">No games yet.</p>
        )}

        {/* XP bar */}
        <div className="rounded-xl bg-[#f5f8fb] p-3 ring-1 ring-[#dfe7ee]">
          {profileLoading && !profile ? (
            <div className="h-[57px] w-full animate-pulse rounded bg-[#dfe7ee]" />
          ) : (
            <XpBar level={level} xpIntoLevel={xpIntoLevel} xpNeededForNext={xpNeededForNext} pct={pct} />
          )}
        </div>

        {/* Stats grid */}
        <div className="grid grid-cols-4 gap-2">
          <Stat label="Games" value={gamesPlayed} accent="border-t-[#009edf]" />
          <Stat label="Perfect" value={perfectGames} accent="border-t-[#17a34a]" />
          <Stat label="Streak" value={longestStreak} accent="border-t-[#ffd60a]" />
          <Stat label="Accuracy" value={accuracy} suffix="%" accent="border-t-[#e21b3c]" />
        </div>

        {/* Per-mode breakdown */}
        {profile?.modeStats && (
          <div className="grid grid-cols-3 gap-2">
            <ModePill label="Classic" games={profile.modeStats.classic.games} points={profile.modeStats.classic.points} tone="primary" />
            <ModePill label="Solo"    games={profile.modeStats.solo.games}    points={profile.modeStats.solo.points}    tone="emerald" />
            <ModePill label="Team"    games={profile.modeStats.team.games}    points={profile.modeStats.team.points}    tone="gray" disabled />
          </div>
        )}

        {/* Rank strip */}
        <Link
          href="/ranking"
          className="flex items-center justify-between rounded-xl bg-primary/5 px-3 py-2.5 ring-1 ring-primary/10 transition hover:bg-primary/10 hover:ring-primary/30"
        >
          <div className="text-[11px] font-semibold text-primary/80">
            {weeklyRank ? <>Week: <span className="font-bold">#{weeklyRank}</span></> : <>No weekly ranking</>}
          </div>
          <div className="text-[11px] font-semibold text-primary/80">
            {monthlyRank ? <>Month: <span className="font-bold">#{monthlyRank}</span></> : <>No monthly ranking</>}
          </div>
          <div className="text-[11px] font-bold text-primary/70">Ranking →</div>
        </Link>

        {/* Badges shelf */}
        {profile && profile.catalog && profile.catalog.length > 0 && (
          <BadgeShelf earned={profile.badges} catalog={profile.catalog} />
        )}

      </div>
    </div>
  )
}

function Stat({ label, value, suffix = "", accent }: {
  label: string
  value: number
  suffix?: string
  accent: string
}) {
  const reduceMotion = useReducedMotion()
  const animatedValue = useMotionValue(reduceMotion ? value : 0)
  const display = useTransform(animatedValue, (current) => `${Math.round(current).toLocaleString("en-US")}${suffix}`)

  useEffect(() => {
    const animation = animate(animatedValue, value, {
      duration: reduceMotion ? 0 : 0.55,
      ease: "easeOut",
    })

    return () => animation.stop()
  }, [animatedValue, reduceMotion, value])

  return (
    <div className={`flex min-w-0 flex-col items-center rounded-xl border-t-[3px] bg-[#f5f8fb] px-1 py-2 ring-1 ring-[#dfe7ee] ${accent}`}>
      <motion.span aria-hidden className="text-[28px] leading-none font-black tabular-nums text-[#0c2233]">
        {display}
      </motion.span>
      <span className="sr-only">{value.toLocaleString("en-US")}{suffix}</span>
      <span className="mt-1 text-[11px] font-extrabold uppercase tracking-wide text-[#5d7182]">{label}</span>
    </div>
  )
}

type BadgeEarned = { id: string; label: string; description: string; emoji: string; category: string; unlockedAt: string }
type BadgeCatalogItem = { id: string; label: string; description: string; emoji: string; category: string }

function BadgeShelf({ earned, catalog }: { earned: BadgeEarned[]; catalog: BadgeCatalogItem[] }) {
  const [showAll, setShowAll] = useState(false)
  const earnedIds = new Set(earned.map(b => b.id))
  // Show earned first (newest unlock first), then locked in catalog order.
  const ordered = [
    ...earned,
    ...catalog.filter(c => !earnedIds.has(c.id)).map(c => ({ ...c, unlockedAt: "" })),
  ]
  const visible = showAll ? ordered : ordered.slice(0, 8)

  return (
    <div className="flex flex-col rounded-xl border border-[#dfe7ee] bg-[#f5f8fb] px-3 pt-2 pb-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#5d7182]">Achievements</span>
        <span className="text-[10px] font-bold tabular-nums text-primary">
          {earned.length} <span className="text-gray-400">/ {catalog.length}</span>
        </span>
      </div>
      <ul className={`flex gap-1.5 px-0.5 py-2 ${showAll ? "flex-wrap" : "overflow-x-auto"}`}>
        {visible.map(b => {
          const unlocked = earnedIds.has(b.id)

          return (
            <li
              key={b.id}
              title={`${b.label} — ${b.description}${unlocked ? "" : " (locked)"}`}
              className={`flex w-[54px] shrink-0 flex-col items-center gap-1 rounded-lg px-0.5 py-1.5 text-center ${
                unlocked
                  ? "bg-[#fff6c2] shadow-[0_0_10px_rgba(255,214,10,.5)] ring-1 ring-[#ffd60a]/50"
                  : "bg-[#dfe7ee] opacity-40 grayscale"
              }`}
            >
              <span aria-hidden className="text-xl leading-none">{b.emoji}</span>
              <span className="w-full truncate text-[9px] leading-tight font-bold text-[#0c2233]">{b.label}</span>
              <span className="sr-only">{unlocked ? "Unlocked" : "Locked"}</span>
            </li>
          )
        })}
      </ul>
      {ordered.length > 8 && (
        <button
          onClick={() => setShowAll(s => !s)}
          className="self-center py-1 text-[11px] font-bold text-[#5d7182] hover:text-[#007ab8]"
        >
          {showAll ? "Show less" : `View all (${ordered.length})`}
        </button>
      )}
    </div>
  )
}

export default PlayerHomeCard


function ModePill({ label, games, points, tone, disabled }: { label: string; games: number; points: number; tone: "primary" | "emerald" | "gray"; disabled?: boolean }) {
  const toneMap: Record<string, string> = {
    primary: "bg-primary/10 text-primary ring-primary/20",
    emerald: "bg-emerald-100 text-emerald-700 ring-emerald-200",
    gray:    "bg-gray-100 text-gray-400 ring-gray-200",
  }
  return (
    <div className={"rounded-xl px-2 py-1.5 text-center ring-1 " + toneMap[tone] + (disabled ? " opacity-60" : "")}>
      <div className="text-[9px] font-bold uppercase tracking-wider opacity-80">{label}</div>
      <div className="mt-0.5 flex items-baseline justify-center gap-1">
        <span className="text-sm font-extrabold">{games}</span>
        <span className="text-[9px] opacity-70">games</span>
      </div>
      <div className="text-[10px] font-semibold opacity-80">{points.toLocaleString("en-US")} pts</div>
    </div>
  )
}
