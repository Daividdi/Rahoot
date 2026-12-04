"use client"

import { STATUS } from "@rahoot/common/types/game/status"
import Button from "@rahoot/web/components/Button"
import Input from "@rahoot/web/components/Input"
import { useEvent, useSocket } from "@rahoot/web/contexts/socketProvider"
import { usePlayerStore } from "@rahoot/web/stores/player"
import { useRouter } from "next/navigation"
import { KeyboardEvent, useEffect, useState, useCallback } from "react"
import clsx from "clsx"
import { abbreviateName } from "@rahoot/web/utils/abbreviateName"

const STORAGE_KEY = "rahoot_v2_name"
const KEEP_KEY    = "rahoot_keep_logged"
const AVATAR_KEY = "rahoot_avatar_cfg"
const FAV_3D_KEY = "rahoot_avatar_3d_id"

const SKIN_COLORS = [
  "f8d9c0", "f2d3b1", "e8b98a", "c68642",
  "9e5622", "8d5524", "613d26", "4a2912",
]
const HAIR_STYLES = [
  { id: "shortHair", label: "Short" },
  { id: "mohawk", label: "Mohawk" },
  { id: "curlyShortHair", label: "Curly" },
  { id: "shavedHead", label: "Shaved" },
  { id: "bunHair", label: "Bun" },
  { id: "straightHair", label: "Straight" },
  { id: "bangs", label: "Bangs" },
  { id: "wavyBob", label: "Wavy" },
  { id: "bowlCutHair", label: "Bowl" },
  { id: "curlyBob", label: "Bob" },
  { id: "froBun", label: "Fro" },
  { id: "braids", label: "Braids" },
]
const HAIR_COLORS = [
  "000000", "2c1b18", "8b4513", "c94e28",
  "d2691e", "e8c41a", "daa520", "c0c0c0",
]
const ACCESSORIES = [
  { id: "none", label: "None", icon: "" },
  { id: "glasses", label: "Glasses", icon: "" },
  { id: "sunglasses", label: "Shades", icon: "" },
  { id: "catEars", label: "Cat Ears", icon: "" },
  { id: "sailormoonCrown", label: "Crown", icon: "" },
  { id: "mustache", label: "Mustache", icon: "" },
  { id: "faceMask", label: "Mask", icon: "" },
  { id: "clownNose", label: "Clown", icon: "" },
  { id: "sleepMask", label: "Sleep", icon: "" },
  { id: "hijab", label: "Hijab", icon: "" },
]
// Hijab colors - expanded palette with traditional, neutral, and trendy options
const HIJAB_COLORS = [
  "000000", "1a3c5e", "2f4f4f", "3c3c3c",   // Black, Navy, Dark Teal, Dark Gray
  "800020", "5c2d91", "8b4513", "704214",     // Burgundy, Purple, Brown, Coffee
  "c4a882", "e8d5b7", "f5e6d3", "ffffff",     // Sand, Nude, Cream, White
  "87ceeb", "e6a8d7", "cc7a6f", "b5651d",     // Serenity Blue, Lilac, Coral/Terra, Brick
]

// Expressions for hijab mode (avataaars style)
const HIJAB_EXPRESSIONS = [
  { id: "smile", eyes: "happy", mouth: "smile", label: "Happy" },
  { id: "default", eyes: "default", mouth: "default", label: "Neutral" },
  { id: "serious", eyes: "default", mouth: "serious", label: "Serious" },
  { id: "wink", eyes: "wink", mouth: "twinkle", label: "Wink" },
  { id: "surprised", eyes: "surprised", mouth: "disbelief", label: "Surprised" },
  { id: "shy", eyes: "squint", mouth: "smile", label: "Shy" },
  { id: "sad", eyes: "cry", mouth: "sad", label: "Sad" },
  { id: "cool", eyes: "hearts", mouth: "twinkle", label: "In Love" },
]

// Big Smile expressions (eyes options)
const BS_EXPRESSIONS = [
  { id: "cheery", label: "Happy" },
  { id: "normal", label: "Normal" },
  { id: "starstruck", label: "Star" },
  { id: "winking", label: "Wink" },
  { id: "confused", label: "Confused" },
  { id: "sleepy", label: "Sleepy" },
  { id: "sad", label: "Sad" },
  { id: "angry", label: "Angry" },
]

const buildAvatarUrl = (seed: string, skin: string, hair: string, hairColor: string, accessory: string, hijabColor: string, hijabExpr: string, bsExpr: string) => {
  if (accessory === "hijab") {
    const expr = HIJAB_EXPRESSIONS.find(e => e.id === hijabExpr) || HIJAB_EXPRESSIONS[0]
    return `/api/avatar?style=avataaars&seed=${encodeURIComponent(seed)}&skin=${skin}&hijabColor=${hijabColor}&mouth=${expr.mouth}&eyes=${expr.eyes}`
  }
  let url = `/api/avatar?style=bigSmile&seed=${encodeURIComponent(seed)}&skin=${skin}&hair=${hair}&hairColor=${hairColor}&eyes=${bsExpr}`
  if (accessory !== "none") url += `&acc=${accessory}`
  return url
}

// Shared with the solo page. A remembered name only counts when the AD account it came
// from was remembered with it; a name saved before accounts were stored (or typed by hand)
// is dropped, so the player signs in with AD once and gets the AD name back.
const ACCOUNT_KEY = "rahoot_v2_account"
function getStoredRealName(): string {
  try {
    const s = sessionStorage.getItem(STORAGE_KEY)
    if (s && sessionStorage.getItem(ACCOUNT_KEY)) return s
    if (localStorage.getItem(KEEP_KEY) === "1") {
      const l = localStorage.getItem(STORAGE_KEY) || ""
      if (l && localStorage.getItem(ACCOUNT_KEY)) return l
    }
    sessionStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(STORAGE_KEY)
    return ""
  } catch { return "" }
}
function saveRealName(name: string, account?: string): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, name)
    if (account) sessionStorage.setItem(ACCOUNT_KEY, account)
    if (localStorage.getItem(KEEP_KEY) === "1") {
      localStorage.setItem(STORAGE_KEY, name)
      if (account) localStorage.setItem(ACCOUNT_KEY, account)
    }
  } catch {}
}
const getStoredAvatar = (): string => { try { return localStorage.getItem(AVATAR_KEY) || "" } catch { return "" } }
const saveAvatarCfg = (data: string) => { try { localStorage.setItem(AVATAR_KEY, data) } catch {} }

const randomItem = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]
const randomSeed = () => Math.random().toString(36).substring(2, 10)

const Username = () => {
  const { socket } = useSocket()
  const { gameId, login, setStatus, reset } = usePlayerStore()
  const router = useRouter()

  const [storedName, setStoredName] = useState("")
  const [realName, setRealName] = useState("")
  const [nickname, setNickname] = useState("")
  const [step, setStep] = useState<"loading" | "register" | "play">("loading")

  const [seed, setSeed] = useState(randomSeed())
  const [skin, setSkin] = useState(randomItem(SKIN_COLORS))
  const [hair, setHair] = useState("shortHair")
  const [hairColor, setHairColor] = useState(randomItem(HAIR_COLORS))
  const [accessory, setAccessory] = useState("none")
  const [hijabColor, setHijabColor] = useState("1a3c5e")
  const [hijabExpr, setHijabExpr] = useState("smile")
  const [bsExpr, setBsExpr] = useState("cheery")
  const [useAvatar, setUseAvatar] = useState(true)
  const [active3dId, setActive3dId] = useState<string | null>(null)
  const [avatarMode, setAvatarMode] = useState<"3d" | "classic">("classic")
  const [ldapUser, setLdapUser]   = useState("")
  const [ldapPass, setLdapPass]   = useState("")
  const [authLoading, setAuthLoading] = useState(false)
  const [authError, setAuthError] = useState("")

  const [mainTab, setMainTab]   = useState<"avatar" | "history">("avatar")
  const [historyData, setHistoryData] = useState<{ history: any[]; leaderboard: any[] } | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)

  // Fetch history when switching to history tab
  const loadHistory = () => {
    if (!socket || !storedName) return
    setHistoryLoading(true)
    ;(socket as any).emit("player:getHistory", { realName: storedName })
    const handler = (data: any) => {
      setHistoryData(data)
      setHistoryLoading(false)
      ;(socket as any).off("player:history", handler)
    }
    ;(socket as any).on("player:history", handler)
  }

  const avatarUrl = avatarMode === "3d" && active3dId
    ? `/api/avatar3d/r3/icons/${active3dId}.png`
    : (useAvatar ? buildAvatarUrl(seed, skin, hair, hairColor, accessory, hijabColor, hijabExpr, bsExpr) : "")
  const avatarConfig = JSON.stringify({ seed, skin, hair, hairColor, accessory, hijabColor, hijabExpr, bsExpr, useAvatar })

  useEffect(() => {
    const saved = getStoredRealName()
    if (saved) { setStoredName(saved); setRealName(saved); setNickname(saved); setStep("play") }
    else { setStep("register") }
    try {
      const fav3d = localStorage.getItem(FAV_3D_KEY)
      if (fav3d) {
        setActive3dId(fav3d)
        setAvatarMode("3d")
      }
    } catch {}
    try {
      const av = getStoredAvatar()
      if (av) {
        const c = JSON.parse(av)
        if (c.seed) setSeed(c.seed); if (c.skin) setSkin(c.skin)
        if (c.hair) setHair(c.hair); if (c.hairColor) setHairColor(c.hairColor)
        if (c.accessory) setAccessory(c.accessory); if (c.hijabColor) setHijabColor(c.hijabColor)
        if (c.hijabExpr) setHijabExpr(c.hijabExpr)
        if (c.bsExpr) setBsExpr(c.bsExpr)
        if (c.useAvatar === false) setUseAvatar(false)
      }
    } catch {}
  }, [])

  const handleShuffle = useCallback(() => {
    setSeed(randomSeed()); setSkin(randomItem(SKIN_COLORS))
    setHair(randomItem(HAIR_STYLES).id); setHairColor(randomItem(HAIR_COLORS))
    setAccessory(randomItem(["none", "none", "none", "glasses", "sunglasses", "catEars", "sailormoonCrown", "mustache"]))
  }, [])

  const handleLdapAuth = () => {
    if (!ldapUser.trim() || !ldapPass.trim()) return
    if (!socket) { setAuthError("Not connected. Please refresh."); return }
    setAuthLoading(true)
    setAuthError("")
    ;(socket as any)?.emit("player:ldapAuth", { username: ldapUser.trim(), password: ldapPass }, (result: any) => {
      setAuthLoading(false)
      if (result?.ok) {
        const abbr = abbreviateName(result.fullName)
        saveRealName(result.fullName, result.account)
        setStoredName(result.fullName)
        setRealName(result.fullName)
        setNickname(abbr)
        setStep("play")
      } else {
        setAuthError(result?.error || "Authentication failed")
        setLdapPass("")
      }
    })
  }

  const handleLogin = () => {
    if (!gameId || !nickname.trim()) return
    const finalRealName = storedName || realName.trim()
    if (finalRealName) saveRealName(finalRealName)
    saveAvatarCfg(avatarConfig)

    ;(socket as any)?.emit("player:login", {
      gameId,
      data: { username: nickname.trim(), realName: finalRealName, avatarUrl },
    })
  }

  const handleKeyDown = (fn: () => void) => (event: KeyboardEvent) => { if (event.key === "Enter") fn() }

  // Server pushes corrected name when manager has renamed this player
  useEvent("player:nameCorrection" as any, (corrected: string) => {
    if (!corrected) return
    saveRealName(corrected)
    setStoredName(corrected)
    setRealName(corrected)
    setNickname(corrected)
  })

  // On socket connect, ask if this clientId has an AKA so the name is
  // pre-filled even before the player joins any game
  useEffect(() => {
    if (!socket) return
    ;(socket as any).emit("player:checkName", (corrected: string | null) => {
      if (!corrected) return
      saveRealName(corrected)
      setStoredName(corrected)
      setRealName(corrected)
      setNickname(corrected)
      setStep(prev => prev === "register" ? "play" : prev)
    })
  }, [socket])

  useEvent("game:successJoin", (gameId) => {
    // Reset streak so it doesn't carry over from a previous quiz
    try { sessionStorage.removeItem("rahoot_streak") } catch {}
    setStatus(STATUS.WAIT, { text: "Waiting for the game to start..." })
    login(nickname.trim()); router.replace(`/game/${gameId}`)
  })

  // Navigate to home when Not you? is clicked (store is reset so player=null)
  useEffect(() => {
    if (step === "register") router.replace("/")
  }, [step, router])

    if (step === "loading") return null

  if (step === "register") return null

  return (
    <div className="card-3d z-10 flex w-full max-w-md flex-col gap-4 rounded-2xl bg-white p-6">
      {/* Tab bar */}
      <div className="flex gap-1 rounded-xl bg-gray-100 p-1">
        <button
          onClick={() => setMainTab("avatar")}
          className={`flex-1 rounded-lg py-2 text-xs font-bold transition-colors ${mainTab === "avatar" ? "bg-white text-primary shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
        >
          Avatar
        </button>
        <button
          onClick={() => { setMainTab("history"); if (!historyData) loadHistory() }}
          className={`flex-1 rounded-lg py-2 text-xs font-bold transition-colors ${mainTab === "history" ? "bg-white text-primary shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
        >
          History
        </button>
      </div>

      {/* Identity bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
            {storedName.charAt(0).toUpperCase()}
          </div>
          <p className="text-sm font-semibold text-gray-700">{storedName}</p>
        </div>
        <button onClick={() => { try { sessionStorage.removeItem("rahoot_v2_name"); localStorage.removeItem("rahoot_v2_name"); sessionStorage.removeItem(ACCOUNT_KEY); localStorage.removeItem(ACCOUNT_KEY); localStorage.removeItem("rahoot_keep_logged") } catch {} reset(); setStep("register"); setRealName(""); setLdapUser(""); setLdapPass(""); setAuthError("") }} className="rounded-full px-3 py-2 text-sm font-semibold text-primary hover:underline">Not you?</button>
      </div>

      {/* Avatar section */}
      <div className="rounded-2xl bg-gradient-to-b from-primary/5 to-primary/10 p-5">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Avatar</p>
          <div className="flex items-center gap-2">
            {active3dId && (
              <button
                onClick={() => setAvatarMode(m => m === "3d" ? "classic" : "3d")}
                className="rounded-full bg-white px-3 py-1 text-[10px] font-semibold text-primary ring-1 ring-primary/30 hover:bg-primary/5 transition-colors"
              >
                {avatarMode === "3d" ? "Use Classic" : "Use 3D"}
              </button>
            )}
            {avatarMode === "classic" && (
              <button
                onClick={() => setUseAvatar(!useAvatar)}
                className={clsx("rounded-full px-3 py-1 text-[10px] font-semibold transition-colors",
                  useAvatar ? "bg-primary text-white" : "bg-gray-200 text-gray-500")}
              >
                {useAvatar ? "On" : "Off"}
              </button>
            )}
          </div>
        </div>

        {avatarMode === "3d" && active3dId ? (
          <div className="flex flex-col items-center py-2">
            <div className="h-40 w-40 overflow-hidden rounded-3xl border-4 border-white bg-white shadow-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/avatar3d/r3/icons/${active3dId}.png`}
                alt="3D avatar"
                className="h-full w-full object-contain p-1"
              />
            </div>
            <p className="mt-3 text-[11px] text-gray-500 text-center">
              Your active 3D avatar. <a href="/avatar" className="font-semibold text-primary hover:underline">Change</a>
            </p>
          </div>
        ) : (<>

        {!useAvatar ? (
          <div className="flex flex-col items-center py-4">
            <div className="flex h-24 w-24 items-center justify-center rounded-2xl border-4 border-white bg-white shadow-md">
              <span className="text-4xl font-bold text-primary/30">{storedName.charAt(0).toUpperCase()}</span>
            </div>
            <p className="mt-3 text-xs text-gray-400">Your initial will be shown instead</p>
          </div>
        ) : (
          <>
            {/* Big avatar display */}
            <div className="flex justify-center mb-4">
              <div className="relative">
                <div className="h-40 w-40 overflow-hidden rounded-3xl border-4 border-white bg-white shadow-lg">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={avatarUrl} alt="Avatar" className="h-full w-full object-contain p-2" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; (e.target as HTMLImageElement).parentElement!.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:3rem;font-weight:bold;color:#009edf55">?</div>' }} />
                </div>
                <button
                  onClick={handleShuffle}
                  className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-primary px-5 py-1.5 text-xs font-semibold text-white shadow-md hover:brightness-110 transition-[filter,transform] active:scale-[0.96]"
                >
                  Shuffle
                </button>
              </div>
            </div>

        {/* Customization grid */}
        <div className="mt-6 flex flex-col gap-3">
          {/* Skin */}
          <div className="flex items-center gap-3">
            <span className="w-10 text-[11px] font-semibold text-gray-500">Skin</span>
            <div className="flex gap-2 flex-1 justify-center">
              {SKIN_COLORS.map(c => (
                <button key={c} onClick={() => setSkin(c)}
                  className={clsx("h-7 w-7 rounded-full border-[3px] transition-all",
                    skin === c ? "border-primary scale-110 shadow-md" : "border-gray-200 hover:scale-105")}
                  style={{ backgroundColor: `#${c}` }} />
              ))}
            </div>
          </div>

          {/* Hair color (Big Smile) or Hijab color */}
          {accessory !== "hijab" ? (
            <div className="flex items-center gap-3">
              <span className="w-10 text-[11px] font-semibold text-gray-500">Hair</span>
              <div className="flex gap-2 flex-1 justify-center">
                {HAIR_COLORS.map(c => (
                  <button key={c} onClick={() => setHairColor(c)}
                    className={clsx("h-7 w-7 rounded-full border-[3px] transition-all",
                      hairColor === c ? "border-primary scale-110 shadow-md" : "border-gray-200 hover:scale-105")}
                    style={{ backgroundColor: `#${c}` }} />
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-gray-500">Hijab Color</span>
              <div className="flex gap-1.5 flex-wrap justify-center">
                {HIJAB_COLORS.map(c => (
                  <button key={c} onClick={() => setHijabColor(c)}
                    className={clsx("h-6 w-6 rounded-full border-[3px] transition-all",
                      hijabColor === c ? "border-primary scale-110 shadow-md" : "border-gray-200 hover:scale-105")}
                    style={{ backgroundColor: `#${c}` }} />
                ))}
              </div>
            </div>
          )}

          {/* Hair style (Big Smile only) */}
          {accessory !== "hijab" && (
            <div className="flex items-center gap-3">
              <span className="w-10 text-[11px] font-semibold text-gray-500">Style</span>
              <div className="flex gap-1.5 flex-1 flex-wrap justify-center">
                {HAIR_STYLES.map(h => (
                  <button key={h.id} onClick={() => setHair(h.id)}
                    className={clsx("rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors",
                      hair === h.id ? "bg-primary text-white shadow-sm" : "bg-white text-gray-500 hover:bg-gray-100")}>
                    {h.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Expression - always visible, uses different options per mode */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-gray-500">Expression</span>
            <div className="flex gap-1.5 flex-wrap justify-center">
              {accessory === "hijab" ? (
                HIJAB_EXPRESSIONS.map(e => (
                  <button key={e.id} onClick={() => setHijabExpr(e.id)}
                    className={clsx("rounded-lg px-2.5 py-1 text-[10px] font-semibold transition-colors",
                      hijabExpr === e.id ? "bg-primary text-white shadow-sm" : "bg-white text-gray-500 hover:bg-gray-100")}>
                    {e.label}
                  </button>
                ))
              ) : (
                BS_EXPRESSIONS.map(e => (
                  <button key={e.id} onClick={() => setBsExpr(e.id)}
                    className={clsx("rounded-lg px-2.5 py-1 text-[10px] font-semibold transition-colors",
                      bsExpr === e.id ? "bg-primary text-white shadow-sm" : "bg-white text-gray-500 hover:bg-gray-100")}>
                    {e.label}
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Accessories */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-gray-500">Accessories</span>
            <div className="flex gap-1.5 flex-wrap justify-center">
              {ACCESSORIES.map(a => (
                <button key={a.id} onClick={() => setAccessory(a.id)}
                  className={clsx("rounded-lg px-2.5 py-1 text-[10px] font-semibold transition-colors",
                    accessory === a.id ? "bg-primary text-white shadow-sm" : "bg-white text-gray-500 hover:bg-gray-100")}>
                  {a.label}
                </button>
              ))}
            </div>
          </div>
        </div>
          </>
        )}
        </>)}
      </div>

      {/* ── Avatar tab ─────────────────────────────────────────── */}
      {mainTab === "avatar" && (
        <Button onClick={handleLogin}>Let&apos;s Go!</Button>
      )}

      {/* ── History tab ─────────────────────────────────────────── */}
      {mainTab === "history" && (
        <div className="flex flex-col gap-3" style={{ maxHeight: "65vh", overflowY: "auto" }}>
          {historyLoading && (
            <div className="flex items-center justify-center py-8 text-gray-400 text-sm">Loading...</div>
          )}

          {!historyLoading && historyData && (
            <>
              {/* Monthly leaderboard */}
              <div>
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-2">Top 10 — {new Date().toLocaleString("en-US", { month: "long", year: "numeric" })}</p>
                {historyData.leaderboard.length === 0 ? (
                  <p className="text-xs text-gray-400 text-center py-3">No games this month yet.</p>
                ) : (
                  <div className="flex flex-col gap-1">
                    {historyData.leaderboard.map((p: any, i: number) => (
                      <div key={i} className={`flex items-center gap-2 rounded-xl px-3 py-2 ${(p.realName || "").toLowerCase() === storedName.toLowerCase() ? "bg-primary/10 border border-primary/20" : "bg-gray-50"}`}>
                        <span className={`w-5 text-center text-xs font-bold shrink-0 ${i === 0 ? "text-amber-500" : i === 1 ? "text-gray-400" : i === 2 ? "text-amber-700" : "text-gray-400"}`}>{i + 1}</span>
                        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-[10px] font-bold text-primary">
                          {(p.realName || "?").charAt(0).toUpperCase()}
                        </div>
                        <p className="flex-1 text-xs font-semibold text-gray-700 truncate">{p.realName}</p>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-bold text-gray-800">{p.points.toLocaleString("en-US")} <span className="text-[9px] text-gray-400">pts</span></p>
                          <p className="text-[9px] text-gray-400">{p.sessions} {p.sessions === 1 ? "game" : "games"}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Player's own history */}
              {historyData.history.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-2">Recent Games</p>
                  <div className="flex flex-col gap-1.5">
                    {historyData.history.map((s: any, i: number) => (
                      <div key={i} className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-gray-700 flex-1 truncate">{s.quizTitle}</p>
                          <span className="text-xs font-bold text-primary shrink-0">{s.player.points} pts</span>
                        </div>
                        <div className="flex items-center gap-3 mt-1">
                          <span className="text-[10px] text-gray-500">#{s.player.rank}</span>
                          <span className="text-[10px] text-green-600 font-semibold">{s.player.correct} correct</span>
                          <span className="text-[10px] text-red-500 font-semibold">{s.player.incorrect} wrong</span>
                          <span className="text-[10px] text-gray-400 ml-auto">{new Date(s.date).toLocaleDateString("en-US")}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {historyData.history.length === 0 && (
                <p className="text-xs text-gray-400 text-center py-3">You haven't played any games yet.</p>
              )}
            </>
          )}

          {/* Reload button */}
          <button
            onClick={loadHistory}
            className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 py-2 text-xs font-semibold text-gray-500 hover:bg-gray-100 transition-colors"
          >
            Refresh
          </button>
        </div>
      )}
    </div>
  )
}

export default Username
