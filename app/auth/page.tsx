"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { ArrowLeft, HeartHandshake, Loader2, ShieldCheck } from "lucide-react";

type AuthMode = "signin" | "signup" | "forgot";

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Generates an organic dual-sine wavy SVG curtain path sweeping across the split card
 * matching the exact fluid wave transition in Orbis.
 */
function buildWaveCurtainPath(
  progress: number,
  direction: "ltr" | "rtl",
  phase: number
): string {
  const w = 1000;
  const h = 640;
  const steps = 28;
  const bell = Math.sin(progress * Math.PI);
  const edgeBase =
    direction === "ltr"
      ? -120 + progress * (w + 240)
      : w + 120 - progress * (w + 240);

  const edgeX = (yNorm: number) => {
    const primary = Math.sin(yNorm * Math.PI * 2.0 + phase) * 62 * bell;
    const secondary = Math.sin(yNorm * Math.PI * 3.6 - phase * 0.7) * 28 * bell;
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

function FloatingBronzeOrbs({ isSignup }: { isSignup: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {/* Large warm 3D champagne-bronze sphere */}
      <div
        className={`orb-float-slow absolute -bottom-24 w-60 h-60 rounded-full opacity-90 ${
          isSignup ? "-left-14" : "-right-12"
        }`}
        style={{
          background:
            "radial-gradient(circle at 32% 26%, #E8CFA8 0%, #B88B52 32%, #745023 68%, #231812 100%)",
          boxShadow:
            "inset -20px -24px 40px rgba(18,12,8,0.68), 0 26px 52px rgba(18,12,8,0.45)",
        }}
      />
      {/* Medium warm toasted-cream & caramel sphere */}
      <div
        className={`orb-float-reverse absolute top-14 w-36 h-36 rounded-full opacity-95 ${
          isSignup ? "-right-8" : "-left-8"
        }`}
        style={{
          background:
            "radial-gradient(circle at 30% 28%, #FAF0DF 0%, #D9B37C 30%, #A67B44 68%, #3B281B 100%)",
          boxShadow:
            "inset -12px -14px 28px rgba(18,12,8,0.52), 0 18px 34px rgba(18,12,8,0.34)",
        }}
      />
      {/* Small floating honey-brass accent sphere */}
      <div
        className={`orb-float-slow absolute bottom-28 w-14 h-14 rounded-full opacity-90 ${
          isSignup ? "right-10" : "left-10"
        }`}
        style={{
          animationDelay: "1.2s",
          background:
            "radial-gradient(circle at 35% 30%, #FDF6E9 0%, #C89B62 45%, #845E2C 100%)",
          boxShadow: "0 12px 24px rgba(18,12,8,0.35)",
        }}
      />
      {/* Soft top warm brass ambient highlight */}
      <div
        className="absolute -top-24 right-4 w-72 h-72 rounded-full blur-3xl opacity-25"
        style={{ background: "radial-gradient(circle, #E2BE89 0%, transparent 70%)" }}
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

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || next === "forgot" || mode === "forgot") {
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
          "radial-gradient(circle at 22% 20%, rgba(166,123,68,0.22) 0%, transparent 45%), radial-gradient(circle at 80% 80%, rgba(132,94,44,0.26) 0%, transparent 48%), linear-gradient(135deg, #16110E 0%, #231812 52%, #1A130F 100%)",
      }}
    >
      {/* Centered Editorial Orbis Split Card matching CNIT Cashmere & Espresso theme */}
      <div className="relative w-full max-w-[920px] min-h-[560px] rounded-[24px] bg-[#FBF8F3] border border-[#E4DACB]/40 shadow-[0_32px_90px_rgba(12,8,5,0.62)] overflow-hidden grid grid-cols-1 lg:grid-cols-2">
        {/* Espresso & Burnished Brass Hero Panel */}
        <div
          className={`relative flex flex-col justify-between p-8 sm:p-10 lg:p-12 text-[#FBF8F3] overflow-hidden transition-all duration-300 ${
            isSignup ? "lg:order-2" : "lg:order-1"
          }`}
          style={{
            background: "linear-gradient(145deg, #2C1E16 0%, #231812 52%, #3B281B 100%)",
          }}
        >
          <FloatingBronzeOrbs isSignup={isSignup} />

          {/* Top Brand */}
          <div className="relative z-10 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EDE3D4]/15 backdrop-blur-md border border-[#C89B62]/35 flex items-center justify-center">
              <HeartHandshake size={17} className="text-[#E2BE89]" />
            </div>
            <div>
              <span className="font-display font-semibold text-lg tracking-tight text-[#FBF8F3] block leading-none">
                CNIT Portal
              </span>
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[#C89B62]">
                Karnataka WCD Dept.
              </span>
            </div>
          </div>

          {/* Main Hero Headline */}
          <div className="relative z-10 my-10 lg:my-0">
            <h1 className="font-display text-4xl sm:text-[44px] font-normal tracking-tight leading-[1.06] text-[#FBF8F3]">
              {isSignup ? (
                <>
                  Hello, <span className="italic text-[#DFBD8B]">friend</span>
                </>
              ) : (
                "Welcome back"
              )}
            </h1>
            <p className="text-[#DFBD8B] text-[11px] font-semibold tracking-[0.14em] uppercase mt-2.5">
              {isSignup
                ? "Start monitoring your district"
                : "Your district's work, in one place"}
            </p>
            <p className="text-[#D9CCBD]/90 text-xs leading-relaxed mt-4 max-w-[295px]">
              {isSignup
                ? "Join Karnataka WCD teams tracking WHO growth standards, MUAC screening, and child nutrition interventions."
                : "Pick up where you left off. All 5,000+ records, risk assessments, and forecasts are right where you left them."}
            </p>

            <div className="mt-7 hidden lg:block">
              <button
                type="button"
                onClick={() => switchModeWithWave(isSignup ? "signin" : "signup")}
                className="px-6 py-2.5 rounded-full border border-[#DFBD8B]/75 bg-[#1C120D]/40 backdrop-blur-sm text-xs font-semibold tracking-wide text-[#FBF8F3] hover:bg-[#FBF8F3] hover:text-[#231812] transition-colors"
              >
                {isSignup ? "Sign In" : "Create Account"}
              </button>
            </div>
          </div>

          <div className="relative z-10 inline-flex w-fit items-center gap-2 rounded-full bg-[#1C120D]/50 backdrop-blur-sm border border-[#C89B62]/20 px-3 py-1.5 text-[11px] text-[#EDE3D4]">
            <ShieldCheck size={14} className="shrink-0 text-[#DFBD8B]" />
            <span>Karnataka WCD Dept. · District RLS Secured</span>
          </div>
        </div>

        {/* Cashmere Ivory Form Panel */}
        <div
          className={`relative flex flex-col justify-center p-7 sm:p-10 lg:p-12 bg-[#FBF8F3] text-[#231812] ${
            isSignup ? "lg:order-1" : "lg:order-2"
          }`}
        >
          <div
            className={`w-full max-w-[350px] mx-auto transition-all duration-300 ${
              formVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"
            }`}
          >
            {/* Mobile Switch Tabs */}
            {mode !== "forgot" && (
              <div className="flex lg:hidden bg-[#F3ECE1] border border-[#E4DACB] rounded-xl p-1 mb-6">
                {(["signin", "signup"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => switchModeWithWave(m)}
                    className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-all ${
                      mode === m
                        ? "bg-[#231812] text-[#FBF8F3] shadow-sm"
                        : "text-[#54463C] hover:text-[#231812]"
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
                className="inline-flex items-center gap-1.5 text-xs text-[#845E2C] hover:text-[#231812] font-semibold mb-5"
              >
                <ArrowLeft size={14} /> Back to Sign In
              </button>
            ) : (
              <div className="hidden lg:flex items-center gap-2.5 mb-5">
                <div className="w-8 h-8 rounded-xl bg-[#EDE3D4] border border-[#DFD2C0] flex items-center justify-center">
                  <HeartHandshake size={16} className="text-[#845E2C]" />
                </div>
                <div>
                  <span className="font-display text-lg font-semibold text-[#231812] tracking-tight leading-none block">
                    CNIT Portal
                  </span>
                  <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-[#845E2C]">
                    ICDS Command Center
                  </span>
                </div>
              </div>
            )}

            <h2 className="font-display text-3xl font-medium text-[#231812] tracking-tight">
              {mode === "signin"
                ? "Sign in"
                : mode === "signup"
                  ? "Create account"
                  : "Reset your password"}
            </h2>
            <p className="text-xs text-[#6E6055] mt-1 mb-6">
              {mode === "signin"
                ? "Welcome back — pick up where you left off."
                : mode === "signup"
                  ? "Register for Karnataka CNIT portal access."
                  : "Enter your registered email to receive a reset link."}
            </p>

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-[#A8432E]/30 bg-[#A8432E]/10 px-3.5 py-2.5 text-xs text-[#8A2F1D] font-medium"
              >
                {error}
              </div>
            )}
            {success && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-[#226048]/30 bg-[#226048]/10 px-3.5 py-2.5 text-xs text-[#226048] font-medium"
              >
                {success}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "signup" && (
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#54463C] mb-1.5"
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
                    className="w-full rounded-lg border border-[#E4DACB] bg-white px-3.5 py-2.5 text-sm text-[#231812] placeholder:text-[#A69584] focus:border-[#845E2C] focus:outline-none focus:ring-4 focus:ring-[#A67B44]/15 transition-all"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#54463C] mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@wcd.karnataka.gov.in"
                  required
                  className="w-full rounded-lg border border-[#E4DACB] bg-white px-3.5 py-2.5 text-sm text-[#231812] placeholder:text-[#A69584] focus:border-[#845E2C] focus:outline-none focus:ring-4 focus:ring-[#A67B44]/15 transition-all"
                />
              </div>

              {mode !== "forgot" && (
                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[#54463C] mb-1.5"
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
                      className="w-full rounded-lg border border-[#E4DACB] bg-white pl-3.5 pr-16 py-2.5 text-sm text-[#231812] placeholder:text-[#A69584] focus:border-[#845E2C] focus:outline-none focus:ring-4 focus:ring-[#A67B44]/15 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-label={showPw ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#75675C] hover:text-[#845E2C] transition-colors"
                    >
                      {showPw ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>
              )}

              {mode === "signin" && (
                <div className="flex items-center justify-between text-xs pt-0.5">
                  <label className="inline-flex items-center gap-2 text-[#54463C] cursor-pointer select-none">
                    <input
                      id="auth-remember"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-[#D4C3AA] text-[#845E2C] accent-[#845E2C]"
                    />
                    Remember me
                  </label>
                  <button
                    type="button"
                    onClick={() => switchModeWithWave("forgot")}
                    className="font-semibold text-[#845E2C] hover:text-[#231812]"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg py-2.5 text-sm font-semibold text-[#FBF8F3] bg-[#231812] hover:bg-[#3B281B] active:scale-[0.99] shadow-md shadow-[#231812]/25 transition-all flex items-center justify-center gap-2 disabled:opacity-70"
              >
                {loading && <Loader2 size={16} className="animate-spin" />}
                {loading
                  ? "Please wait..."
                  : mode === "signin"
                    ? "Sign in"
                    : mode === "signup"
                      ? "Create account"
                      : "Send Reset Link"}
              </button>
            </form>

            {mode !== "forgot" && (
              <div className="mt-6 text-center text-xs text-[#6E6055]">
                {mode === "signin" ? (
                  <>
                    Don&apos;t have an account?{" "}
                    <button
                      type="button"
                      onClick={() => switchModeWithWave("signup")}
                      className="font-semibold text-[#845E2C] hover:underline"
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
                      className="font-semibold text-[#845E2C] hover:underline"
                    >
                      Sign in
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Fluid Organic Espresso-Bronze SVG Wave Curtain Overlay */}
        {waveActive && (
          <svg
            className="pointer-events-none absolute inset-0 z-30 h-full w-full"
            viewBox="0 0 1000 640"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="atelierEspressoWave" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#2C1E16" />
                <stop offset="52%" stopColor="#231812" />
                <stop offset="100%" stopColor="#4A321F" />
              </linearGradient>
            </defs>
            <path d={wavePath} fill="url(#atelierEspressoWave)" />
          </svg>
        )}
      </div>
    </div>
  );
}
