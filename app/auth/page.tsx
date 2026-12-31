"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Activity, ArrowLeft, Loader2, ShieldCheck } from "lucide-react";

type AuthMode = "signin" | "signup" | "forgot";

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Generates an organic wavy SVG curtain path sweeping across the split card
 * (inspired by the fluid dual-sine curtain transition in Orbis).
 */
function buildWaveCurtainPath(
  progress: number,
  direction: "ltr" | "rtl",
  phase: number
): string {
  const w = 1000;
  const h = 640;
  const steps = 28;

  // Bell curve peaks smoothly at mid-sweep so the organic wave bulges naturally
  const bell = Math.sin(progress * Math.PI);
  const edgeBase =
    direction === "ltr"
      ? -120 + progress * (w + 240)
      : w + 120 - progress * (w + 240);

  const edgeX = (yNorm: number) => {
    const primary = Math.sin(yNorm * Math.PI * 2.1 + phase) * 58 * bell;
    const secondary = Math.sin(yNorm * Math.PI * 3.8 - phase * 0.7) * 26 * bell;
    return edgeBase + primary + secondary;
  };

  if (direction === "ltr") {
    let d = `M 0 0 L ${edgeX(0).toFixed(1)} 0`;
    for (let i = 1; i <= steps; i++) {
      const yNorm = i / steps;
      d += ` L ${edgeX(yNorm).toFixed(1)} ${(yNorm * h).toFixed(1)}`;
    }
    d += ` L 0 ${h} Z`;
    return d;
  }

  let d = `M ${w} 0 L ${edgeX(0).toFixed(1)} 0`;
  for (let i = 1; i <= steps; i++) {
    const yNorm = i / steps;
    d += ` L ${edgeX(yNorm).toFixed(1)} ${(yNorm * h).toFixed(1)}`;
  }
  d += ` L ${w} ${h} Z`;
  return d;
}

function FloatingOrbs() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {/* Large glossy foreground sphere */}
      <div
        className="orb-float-slow absolute -bottom-16 -right-12 w-56 h-56 rounded-full"
        style={{
          background:
            "radial-gradient(circle at 32% 28%, rgba(255,255,255,0.52) 0%, rgba(45,212,191,0.45) 26%, rgba(13,148,136,0.92) 64%, rgba(6,78,59,0.98) 100%)",
          boxShadow:
            "inset -18px -22px 36px rgba(2,44,34,0.65), 0 24px 48px rgba(4,47,46,0.45)",
        }}
      />
      {/* Medium translucent floating sphere */}
      <div
        className="orb-float-reverse absolute top-16 -left-10 w-36 h-36 rounded-full opacity-90"
        style={{
          background:
            "radial-gradient(circle at 30% 30%, rgba(255,255,255,0.55) 0%, rgba(125,211,252,0.4) 30%, rgba(14,116,144,0.88) 72%, rgba(8,51,68,0.95) 100%)",
          boxShadow:
            "inset -12px -14px 28px rgba(8,51,68,0.55), 0 18px 34px rgba(8,51,68,0.35)",
        }}
      />
      {/* Small accent bubble */}
      <div
        className="orb-float-slow absolute top-1/2 right-12 w-12 h-12 rounded-full opacity-80"
        style={{
          animationDelay: "1.4s",
          background:
            "radial-gradient(circle at 35% 30%, rgba(255,255,255,0.75) 0%, rgba(94,234,212,0.55) 45%, rgba(15,118,110,0.85) 100%)",
          boxShadow: "0 10px 24px rgba(4,47,46,0.35)",
        }}
      />
      {/* Ambient highlight wash */}
      <div
        className="absolute -top-20 right-0 w-72 h-72 rounded-full blur-3xl opacity-25"
        style={{ background: "radial-gradient(circle, #5eead4 0%, transparent 70%)" }}
      />
    </div>
  );
}

export default function AuthPage() {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Wave curtain animation state
  const [waveActive, setWaveActive] = useState(false);
  const [wavePath, setWavePath] = useState("");
  const [formVisible, setFormVisible] = useState(true);
  const rafRef = useRef<number | null>(null);

  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("cnit-remember-email");
      if (saved) setEmail(saved);
    } catch {
      // Ignore storage access errors
    }
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  function switchModeWithWave(next: AuthMode) {
    if (next === mode) return;
    setError("");
    setSuccess("");

    // Skip wave sweep for forgot-password subview or reduced motion users
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (
      prefersReduced ||
      next === "forgot" ||
      mode === "forgot"
    ) {
      setMode(next);
      return;
    }

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }

    const direction: "ltr" | "rtl" = next === "signup" ? "ltr" : "rtl";
    const phase = Math.random() * Math.PI * 2;
    const duration = 680;
    const start = performance.now();
    let swapped = false;

    setWaveActive(true);
    setFormVisible(false);

    const tick = (now: number) => {
      const raw = Math.min(1, (now - start) / duration);
      const eased = easeInOutCubic(raw);

      // Phase 1 (0 -> 0.5): wave sweeps across to cover the card
      // Phase 2 (0.5 -> 1): wave retreats from the opposite side revealing swapped panels
      if (raw < 0.5) {
        const p = eased * 2;
        setWavePath(buildWaveCurtainPath(p, direction, phase));
      } else {
        if (!swapped) {
          swapped = true;
          setMode(next);
        }
        const p = 1 - (eased - 0.5) * 2;
        setWavePath(
          buildWaveCurtainPath(p, direction === "ltr" ? "rtl" : "ltr", phase + 0.8)
        );
      }

      if (raw < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setWaveActive(false);
        setWavePath("");
        setFormVisible(true);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);
    try {
      if (mode === "signin") {
        const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
        if (signInErr) throw signInErr;
        try {
          if (rememberMe) {
            window.localStorage.setItem("cnit-remember-email", email);
          } else {
            window.localStorage.removeItem("cnit-remember-email");
          }
        } catch {
          // Ignore storage errors
        }
        router.push("/dashboard");
      } else if (mode === "signup") {
        const { error: signUpErr } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } },
        });
        if (signUpErr) throw signUpErr;
        setSuccess("Account created! Check your email to verify, then sign in.");
        switchModeWithWave("signin");
      } else {
        const redirectTo =
          typeof window !== "undefined" ? `${window.location.origin}/auth` : undefined;
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo,
        });
        if (resetErr) throw resetErr;
        setSuccess("Password reset link sent! Check your inbox.");
      }
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err ?? "");
      if (
        raw.toLowerCase().includes("failed to fetch") ||
        raw.toLowerCase().includes("networkerror")
      ) {
        setError(
          "Unable to reach Supabase Auth (Failed to fetch). Check your internet connection or verify that the Supabase project is active."
        );
      } else {
        setError(raw || "Something went wrong.");
      }
    } finally {
      setLoading(false);
    }
  }

  const isSignup = mode === "signup";

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 sm:p-6 md:p-10 relative overflow-hidden"
      style={{
        background:
          "radial-gradient(circle at 18% 20%, rgba(20,184,166,0.22) 0%, transparent 45%), radial-gradient(circle at 82% 85%, rgba(2,132,199,0.20) 0%, transparent 45%), #071022",
      }}
    >
      {/* Subtle outer ambient grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
        aria-hidden="true"
      />

      {/* Centered Split-Panel Card */}
      <div className="relative w-full max-w-[940px] min-h-[580px] rounded-[28px] bg-white shadow-[0_32px_90px_rgba(0,0,0,0.55)] overflow-hidden grid grid-cols-1 lg:grid-cols-2">
        {/* Hero Panel (swaps side smoothly between Sign In & Create Account) */}
        <div
          className={`relative flex flex-col justify-between p-8 sm:p-10 lg:p-12 text-white overflow-hidden transition-all duration-300 ${
            isSignup ? "lg:order-2" : "lg:order-1"
          }`}
          style={{
            background:
              "linear-gradient(145deg, #0f766e 0%, #0d9488 46%, #0369a1 100%)",
          }}
        >
          <FloatingOrbs />

          <div className="relative z-10 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center shadow-lg">
              <Activity size={20} className="text-white" />
            </div>
            <div>
              <div className="font-bold text-base tracking-tight leading-tight">CNIT Portal</div>
              <div className="text-[11px] text-teal-100/85 font-mono">Karnataka WCD Dept.</div>
            </div>
          </div>

          <div className="relative z-10 my-10 lg:my-0">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight uppercase">
              {isSignup ? "Hello, friend" : "Welcome back"}
            </h1>
            <p className="text-teal-50/90 text-sm font-medium mt-2 tracking-wide">
              {isSignup
                ? "Start monitoring child health outcomes together"
                : "Your district nutrition command center, in one place"}
            </p>
            <p className="text-teal-100/75 text-xs leading-relaxed mt-4 max-w-xs">
              {isSignup
                ? "Register your WCD officer account for WHO LMS clinical risk scoring, longitudinal growth curves, and real-time triage across Karnataka."
                : "Track 5,000+ child health records, MUAC/WHO Z-scores, welfare scheme coverage, and 6-month cohort forecasts securely."}
            </p>

            <div className="mt-6 hidden lg:block">
              <button
                type="button"
                onClick={() => switchModeWithWave(isSignup ? "signin" : "signup")}
                className="px-6 py-2.5 rounded-full border border-white/60 text-xs font-semibold tracking-wide text-white hover:bg-white hover:text-teal-800 transition-colors"
              >
                {isSignup ? "Sign In" : "Create Account"}
              </button>
            </div>
          </div>

          <div className="relative z-10 flex items-center gap-2 text-[11px] text-teal-100/75">
            <ShieldCheck size={14} className="shrink-0" />
            <span>Protected by District Row-Level Security</span>
          </div>
        </div>

        {/* Crisp White Form Panel */}
        <div
          className={`relative flex flex-col justify-center p-7 sm:p-10 lg:p-12 bg-white text-slate-900 ${
            isSignup ? "lg:order-1" : "lg:order-2"
          }`}
        >
          <div
            className={`w-full max-w-[360px] mx-auto transition-all duration-300 ${
              formVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"
            }`}
          >
            {/* Mobile Branded Mode Switch */}
            {mode !== "forgot" && (
              <div className="flex lg:hidden bg-slate-100 rounded-xl p-1 mb-6">
                {(["signin", "signup"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => switchModeWithWave(m)}
                    className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-all ${
                      mode === m
                        ? "bg-teal-600 text-white shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {m === "signin" ? "Sign In" : "Create Account"}
                  </button>
                ))}
              </div>
            )}

            {mode === "forgot" ? (
              <button
                type="button"
                onClick={() => switchModeWithWave("signin")}
                className="inline-flex items-center gap-1.5 text-xs text-teal-700 hover:text-teal-800 font-semibold mb-5"
              >
                <ArrowLeft size={14} /> Back to Sign In
              </button>
            ) : (
              <div className="hidden lg:flex items-center gap-2 mb-6">
                <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-teal-600 to-sky-600 flex items-center justify-center">
                  <Activity size={14} className="text-white" />
                </div>
                <span className="text-sm font-bold text-slate-800 tracking-tight">
                  Karnataka CNIT
                </span>
              </div>
            )}

            <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              {mode === "signin"
                ? "Sign in"
                : mode === "signup"
                  ? "Create account"
                  : "Reset your password"}
            </h2>
            <p className="text-xs text-slate-500 mt-1 mb-6">
              {mode === "signin"
                ? "Enter your officer credentials to access the portal"
                : mode === "signup"
                  ? "Fill in your details to request portal access"
                  : "Enter your registered email to receive a reset link"}
            </p>

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 font-medium"
              >
                {error}
              </div>
            )}
            {success && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-800 font-medium"
              >
                {success}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "signup" && (
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    required
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-teal-500/15 transition-all"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="officer@wcd.karnataka.gov.in"
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-teal-500/15 transition-all"
                />
              </div>

              {mode !== "forgot" && (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPw ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Your password"
                      required
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-3.5 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-teal-500/15 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-label={showPw ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-teal-700 transition-colors"
                    >
                      {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              )}

              {mode === "signin" && (
                <div className="flex items-center justify-between text-xs pt-0.5">
                  <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                    <input
                      id="auth-remember"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600 accent-teal-600"
                    />
                    Remember me
                  </label>
                  <button
                    type="button"
                    onClick={() => switchModeWithWave("forgot")}
                    className="font-semibold text-teal-700 hover:text-teal-800"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl py-3 text-sm font-semibold text-white shadow-lg shadow-teal-600/25 hover:brightness-105 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-70"
                style={{
                  background: "linear-gradient(135deg, #0d9488 0%, #0284c7 100%)",
                }}
              >
                {loading && <Loader2 size={16} className="animate-spin" />}
                {loading
                  ? "Please wait..."
                  : mode === "signin"
                    ? "Sign In"
                    : mode === "signup"
                      ? "Create Account"
                      : "Send Reset Link"}
              </button>
            </form>

            {mode !== "forgot" && (
              <div className="mt-6 text-center text-xs text-slate-500">
                {mode === "signin" ? (
                  <>
                    Don&apos;t have an account?{" "}
                    <button
                      type="button"
                      onClick={() => switchModeWithWave("signup")}
                      className="font-semibold text-teal-700 hover:underline"
                    >
                      Sign up
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{" "}
                    <button
                      type="button"
                      onClick={() => switchModeWithWave("signin")}
                      className="font-semibold text-teal-700 hover:underline"
                    >
                      Sign in
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Fluid Organic SVG Wave Curtain Overlay */}
        {waveActive && (
          <svg
            className="pointer-events-none absolute inset-0 z-30 h-full w-full"
            viewBox="0 0 1000 640"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="cnitWaveGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0f766e" />
                <stop offset="50%" stopColor="#0d9488" />
                <stop offset="100%" stopColor="#0369a1" />
              </linearGradient>
            </defs>
            <path d={wavePath} fill="url(#cnitWaveGrad)" />
          </svg>
        )}
      </div>
    </div>
  );
}
