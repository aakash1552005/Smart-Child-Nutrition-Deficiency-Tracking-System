"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Activity, ArrowLeft } from "lucide-react";

type AuthMode = "signin" | "signup" | "forgot";

export default function AuthPage() {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const router = useRouter();
  const supabase = createClient();

  function switchMode(next: AuthMode) {
    setMode(next);
    setError("");
    setSuccess("");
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
        router.push("/dashboard");
      } else if (mode === "signup") {
        const { error: signUpErr } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } },
        });
        if (signUpErr) throw signUpErr;
        setSuccess("Account created! Check your email to verify, then sign in.");
        setMode("signin");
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

  return (
    <div className="min-h-screen flex bg-[#0f172a]">
      {/* Left Panel */}
      <div className="hidden lg:flex w-[45%] flex-col justify-between p-12 bg-gradient-to-br from-[#042f2e] to-[#0f172a]">
        <div>
          <div className="flex items-center gap-3 mb-12">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0d9488] to-[#14b8a6] flex items-center justify-center">
              <Activity size={20} color="white" />
            </div>
            <div>
              <div className="font-bold text-white text-base">CNIT Portal</div>
              <div className="text-[11px] text-teal-400 font-mono">Karnataka WCD Dept.</div>
            </div>
          </div>

          <h1 className="text-4xl font-extrabold text-white leading-tight mb-4">
            Child Nutrition
            <br />
            <span className="text-teal-400">Intelligence</span> System
          </h1>
          <p className="text-slate-400 leading-relaxed max-w-sm text-sm">
            A unified platform for monitoring, predicting and improving child nutrition outcomes
            across Karnataka districts.
          </p>

          <div className="mt-10 flex flex-col gap-4">
            {[
              ["Real-time Monitoring", "Live child nutrition data across Karnataka"],
              ["WHO LMS & ML Risk Engine", "Calibrated ensemble risk + 7 deficiency screeners"],
              ["5,000+ Records", "District-scoped Row Level Security & audit trails"],
              ["Scenario Simulator", "6-month anchored trajectory & ICDS intervention planner"],
            ].map(([title, desc]) => (
              <div key={title} className="flex gap-3 items-start">
                <div className="w-2 h-2 rounded-full bg-teal-400 mt-1.5 shrink-0" />
                <div>
                  <div className="text-white font-semibold text-sm">{title}</div>
                  <div className="text-slate-500 text-xs mt-0.5">{desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="text-slate-700 text-xs">Karnataka WCD Department</div>
      </div>

      {/* Right Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-8">
        <div className="w-full max-w-[420px]">
          <div className="bg-[rgba(23,32,51,0.85)] border border-slate-400/10 rounded-[20px] p-7 sm:p-8">
            {mode === "forgot" ? (
              <button
                type="button"
                onClick={() => switchMode("signin")}
                className="inline-flex items-center gap-1.5 text-xs text-teal-400 hover:text-teal-300 font-medium mb-4"
              >
                <ArrowLeft size={14} /> Back to Sign In
              </button>
            ) : (
              <div className="flex bg-[#0f172a]/80 rounded-xl p-1 mb-6">
                {(["signin", "signup"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => switchMode(m)}
                    className={`flex-1 py-2.5 rounded-[10px] font-semibold text-sm transition-all ${
                      mode === m
                        ? "bg-gradient-to-br from-[#0d9488] to-[#14b8a6] text-white"
                        : "bg-transparent text-slate-500 hover:text-slate-300"
                    }`}
                  >
                    {m === "signin" ? "Sign In" : "Create Account"}
                  </button>
                ))}
              </div>
            )}

            <h2 className="text-white font-bold text-xl mb-1">
              {mode === "signin"
                ? "Welcome back"
                : mode === "signup"
                  ? "Create your account"
                  : "Reset your password"}
            </h2>
            <p className="text-slate-400 text-[13px] mb-6">
              {mode === "signin"
                ? "Access the Karnataka CNIT Portal"
                : mode === "signup"
                  ? "Register to access the nutrition portal"
                  : "Enter your registered email to receive a reset link"}
            </p>

            {error && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-300 px-4 py-3 rounded-[10px] text-[13px] mb-4">
                {error}
              </div>
            )}
            {success && (
              <div className="bg-teal-500/10 border border-teal-500/20 text-teal-300 px-4 py-3 rounded-[10px] text-[13px] mb-4">
                {success}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              {mode === "signup" && (
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="block text-slate-400 text-xs font-medium mb-1.5"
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
                    className="input-field w-full px-4 py-3 rounded-[10px] text-sm"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-slate-400 text-xs font-medium mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="input-field w-full px-4 py-3 rounded-[10px] text-sm"
                />
              </div>

              {mode !== "forgot" && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="auth-password"
                      className="block text-slate-400 text-xs font-medium"
                    >
                      Password
                    </label>
                    {mode === "signin" && (
                      <button
                        type="button"
                        onClick={() => switchMode("forgot")}
                        className="text-[11px] text-teal-400 hover:text-teal-300 font-medium"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPw ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Your password"
                      required
                      className="input-field w-full pl-4 pr-11 py-3 rounded-[10px] text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-label={showPw ? "Hide password" : "Show password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                    >
                      {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn-primary py-3.5 rounded-xl text-sm mt-1 disabled:opacity-70"
              >
                {loading
                  ? "Please wait..."
                  : mode === "signin"
                    ? "Sign In"
                    : mode === "signup"
                      ? "Create Account"
                      : "Send Reset Link"}
              </button>
            </form>
          </div>
          <p className="text-center text-slate-600 text-xs mt-5">
            Smart Public Nutrition Deficiency Tracking System
            <br />
            Karnataka WCD Department
          </p>
        </div>
      </div>
    </div>
  );
}
