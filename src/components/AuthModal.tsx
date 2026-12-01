import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  LogIn,
  UserPlus,
  ShieldCheck,
  Mail,
  Lock,
  X,
  ExternalLink,
  Key,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Layers,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import {
  derivWS,
  DEFAULT_DERIV_APP_ID,
  DEFAULT_DERIV_REDIRECT_URL,
} from '../lib/derivWS';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';
import { formatMoney } from '../lib/currency';
import { DerivLinkedAccount } from '../types/trading';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose }) => {
  const {
    user,
    userProfile,
    signInWithGoogle,
    signInEmail,
    signUpEmail,
    signInWithDerivOAuth,
    updateAccountMode,
  } = useAuth();

  // Active sub-tab: 'deriv_oauth' (primary) | 'cloud_email'
  const [activeTab, setActiveTab] = useState<'deriv_oauth' | 'cloud_email'>('deriv_oauth');
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Deriv OAuth states
  const [isOAuthWaiting, setIsOAuthWaiting] = useState(false);
  const [appIdInput, setAppIdInput] = useState<string>(() => {
    return localStorage.getItem('deriv_app_id') || DEFAULT_DERIV_APP_ID;
  });
  const [redirectUrlInput, setRedirectUrlInput] = useState<string>(() => {
    return localStorage.getItem('deriv_redirect_url') || DEFAULT_DERIV_REDIRECT_URL;
  });
  const [showAdvancedAppId, setShowAdvancedAppId] = useState(false);
  const [manualCallbackInput, setManualCallbackInput] = useState('');
  const [showManualPaste, setShowManualPaste] = useState(false);

  // Current Deriv connection diagnostics
  const currentDiagnostics = derivWS.getDiagnostics();
  const linkedAccounts = derivWS.getLinkedAccounts();
  const isCurrentlyAuthorized = currentDiagnostics.hasToken && currentDiagnostics.authorized;

  // Handle OAuth 2.0 PKCE code/state callback parameters if redirected directly to root URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    const state = urlParams.get('state');
    if (!code || !state) return;

    // Strip code & state from URL immediately
    window.history.replaceState({}, document.title, window.location.pathname);

    (async () => {
      try {
        setLoading(true);
        const savedAccountId = localStorage.getItem('deriv_active_loginid');
        const res = await fetch('/api/auth/deriv/exchange', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, state, savedAccountId }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setError(data.error || 'OAuth PKCE token exchange failed.');
          sound.play('alert');
          return;
        }

        const cleanAppId = appIdInput.trim() || DEFAULT_DERIV_APP_ID;
        derivWS.setAppAndRedirect(cleanAppId, redirectUrlInput.trim() || DEFAULT_DERIV_REDIRECT_URL);
        await derivWS.completeServerSession(data);
        await signInWithDerivOAuth(
          data.accounts || [],
          '',
          data.selectedAccountId || data.accounts?.[0]?.account || '',
          cleanAppId
        );
        sound.play('win');
        setSuccessMsg(
          `Connected ${data.selectedAccountId || 'Deriv Account'} (${data.accounts?.length || 1} account(s) linked)`
        );
      } catch (e: any) {
        setError(e?.message || 'OAuth exchange error.');
      } finally {
        setLoading(false);
      }
    })();
  }, [appIdInput, redirectUrlInput, signInWithDerivOAuth]);

  // Listen strictly for same-origin Deriv OAuth postMessage callbacks from popup
  useEffect(() => {
    if (!isOpen) return;

    const handleOAuthMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }

      if (event.data?.type === 'DERIV_OAUTH_SUCCESS') {
        const { accounts, selectedAccountId, selectedAccount, authMethod, expiresAt } = event.data;
        const resolvedAccount =
          selectedAccountId || selectedAccount?.account || accounts?.[0]?.account || '';
        setIsOAuthWaiting(false);
        setLoading(true);

        try {
          const cleanAppId = appIdInput.trim() || DEFAULT_DERIV_APP_ID;
          const cleanRedirect = redirectUrlInput.trim() || DEFAULT_DERIV_REDIRECT_URL;
          derivWS.setAppAndRedirect(cleanAppId, cleanRedirect);

          await derivWS.completeServerSession({
            authMethod,
            appId: cleanAppId,
            accounts: accounts || [],
            selectedAccountId: resolvedAccount,
            selectedAccount,
          });

          await signInWithDerivOAuth(accounts || [], '', resolvedAccount, cleanAppId);

          sound.play('win');
          setSuccessMsg(
            `Successfully connected ${resolvedAccount || 'Deriv Account'}! (${accounts?.length || 1} account(s) linked)`
          );

          setTimeout(() => {
            setSuccessMsg(null);
            onClose();
          }, 1400);
        } catch (err: any) {
          console.error('Failed to finalize Deriv OAuth login:', err);
          setError(err?.message || 'Failed to finalize Deriv login.');
        } finally {
          setLoading(false);
        }
      } else if (event.data?.type === 'DERIV_OAUTH_ERROR') {
        setIsOAuthWaiting(false);
        setError(`Deriv Authorization Error: ${event.data.error || 'Authentication rejected'}`);
        sound.play('alert');
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [isOpen, appIdInput, redirectUrlInput, signInWithDerivOAuth, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Launch Deriv OAuth 2.0 PKCE Popup
  const handleLaunchDerivOAuth = async () => {
    setError(null);
    setSuccessMsg(null);
    const cleanAppId = appIdInput.trim() || DEFAULT_DERIV_APP_ID;

    try {
      setIsOAuthWaiting(true);
      sound.play('click');

      const rawRedirect = redirectUrlInput.trim() || DEFAULT_DERIV_REDIRECT_URL;
      derivWS.setAppAndRedirect(cleanAppId, rawRedirect);

      const res = await fetch(
        `/api/auth/deriv/url?app_id=${encodeURIComponent(cleanAppId)}&redirect_uri=${encodeURIComponent(rawRedirect)}`,
        { credentials: 'include' }
      );
      if (!res.ok) {
        throw new Error('Failed generating server PKCE authorization URL.');
      }
      const data = await res.json();
      const oauthUrl = data.url;
      if (!oauthUrl) {
        throw new Error('Missing OAuth PKCE authorization URL from server.');
      }

      const popupWidth = 520;
      const popupHeight = 720;
      const left = window.screenX + (window.outerWidth - popupWidth) / 2;
      const top = window.screenY + (window.outerHeight - popupHeight) / 2;

      const popup = window.open(
        oauthUrl,
        'deriv_oauth_popup',
        `width=${popupWidth},height=${popupHeight},left=${left},top=${top},status=no,toolbar=no,menubar=no,scrollbars=yes`
      );

      if (!popup) {
        setIsOAuthWaiting(false);
        setError('Popup was blocked by your browser. Please allow popups or use PAT / API token import below.');
        setShowManualPaste(true);
        return;
      }

      const timer = setInterval(() => {
        if (popup.closed) {
          clearInterval(timer);
          setIsOAuthWaiting(false);
        }
      }, 1000);
    } catch (err: any) {
      console.error('Deriv OAuth launch failed:', err);
      setIsOAuthWaiting(false);
      setError(err?.message || 'Could not launch Deriv OAuth window.');
    }
  };

  // Manual PAT or OAuth code callback fallback (no raw token storage in localStorage)
  const handleParseManualCallback = async () => {
    const rawInput = manualCallbackInput.trim();
    if (!rawInput) return;
    setError(null);
    setLoading(true);
    try {
      const cleanAppId = appIdInput.trim() || DEFAULT_DERIV_APP_ID;
      const savedAccountId = localStorage.getItem('deriv_active_loginid');

      if (rawInput.includes('code=') && rawInput.includes('state=')) {
        const queryPart = rawInput.includes('?') ? rawInput.split('?')[1] : rawInput;
        const params = new URLSearchParams(queryPart);
        const code = params.get('code') || '';
        const state = params.get('state') || '';
        const exRes = await fetch('/api/auth/deriv/exchange', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, state, savedAccountId }),
        });
        const exData = await exRes.json();
        if (!exRes.ok || !exData.success) {
          throw new Error(exData.error || 'OAuth code exchange failed.');
        }
        await derivWS.completeServerSession(exData);
        await signInWithDerivOAuth(exData.accounts || [], '', exData.selectedAccountId || '', cleanAppId);
        sound.play('win');
        setSuccessMsg(`Imported ${exData.selectedAccountId || 'Deriv account'} securely!`);
        setTimeout(() => {
          setSuccessMsg(null);
          onClose();
        }, 1200);
        return;
      }

      // Treat as PAT or WS v3 API Token via server vault first
      const patRes = await fetch('/api/auth/deriv/pat', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: rawInput, appId: cleanAppId, savedAccountId }),
      });
      const patData = await patRes.json();

      if (patRes.ok && patData.success) {
        await derivWS.completeServerSession(patData);
        await signInWithDerivOAuth(patData.accounts || [], '', patData.selectedAccountId || '', cleanAppId);
        sound.play('win');
        setSuccessMsg(`Authenticated ${patData.selectedAccountId || 'Deriv account'} via server vault!`);
        setTimeout(() => {
          setSuccessMsg(null);
          onClose();
        }, 1200);
        return;
      }

      if (patData.legacyCandidate) {
        const testRes = await derivWS.testToken(rawInput, cleanAppId);
        if (testRes.success && testRes.authorize) {
          derivWS.connectWithLegacyToken(rawInput, cleanAppId);
          await signInWithDerivOAuth(
            [
              {
                account: testRes.authorize.loginid,
                currency: testRes.authorize.currency || 'USD',
                isVirtual: Boolean(testRes.authorize.is_virtual),
                balance: Number(testRes.authorize.balance ?? 0),
              },
            ],
            '',
            testRes.authorize.loginid,
            cleanAppId
          );
          sound.play('win');
          setSuccessMsg(`Connected legacy session for ${testRes.authorize.loginid} (memory-only)!`);
          setTimeout(() => {
            setSuccessMsg(null);
            onClose();
          }, 1200);
          return;
        }
      }

      throw new Error(patData.error || 'Token authentication failed.');
    } catch (err: any) {
      setError(err?.message || 'Failed to authenticate provided credentials.');
    } finally {
      setLoading(false);
    }
  };

  // Email / Password submission
  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (isSignUp) {
        await signUpEmail(email, password);
      } else {
        await signInEmail(email, password);
      }
      sound.play('win');
      onClose();
    } catch (err: any) {
      console.error('Auth error:', err);
      let msg = err.message || 'Authentication failed';
      if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password') {
        msg = 'Invalid email or password credentials.';
      } else if (err.code === 'auth/email-already-in-use') {
        msg = 'An account with this email already exists. Please log in.';
      } else if (err.code === 'auth/weak-password') {
        msg = 'Password should be at least 6 characters.';
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // Google Sign-In
  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      sound.play('win');
      onClose();
    } catch (err: any) {
      console.error('Google Sign In error:', err);
      setError(err.message || 'Failed to sign in with Google');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-lg max-h-[92vh] overflow-y-auto surface-card border border-theme shadow-2xl rounded-2xl p-5 sm:p-6 text-theme-primary">
        {/* Close Button */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onClose();
          }}
          aria-label="Close authentication modal"
          className="absolute top-3 right-3 min-w-[44px] min-h-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary hover:bg-slate-800/60 rounded-lg transition-colors z-10"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center gap-3 mb-5 pr-10">
          <div className="p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 flex items-center justify-center shrink-0">
            {/* Deriv Logo Glyph */}
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-1-13h2v6h-2zm0 8h2v2h-2z" fillOpacity="0" />
              <circle cx="12" cy="12" r="10" fill="#ef4444" fillOpacity="0.15" stroke="#ef4444" strokeWidth="1.5" />
              <path d="M8 8l8 4-8 4V8z" fill="#ef4444" />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="auth-modal-title" className="text-lg sm:text-xl font-bold text-theme-primary">
                {activeTab === 'deriv_oauth' ? 'Deriv Authentication' : 'Cloud Terminal Account'}
              </h2>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/30">
                OAuth 2.0
              </span>
            </div>
            <p className="text-xs text-theme-secondary">
              Securely authenticate your Deriv real &amp; demo accounts without leaving the app
            </p>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center p-1 surface-muted rounded-xl border border-theme mb-5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('deriv_oauth');
              setError(null);
            }}
            className={`flex-1 min-h-[44px] py-2 rounded-lg flex items-center justify-center gap-2 transition-all ${
              activeTab === 'deriv_oauth'
                ? 'bg-rose-500 text-white shadow-md shadow-rose-950/50'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Deriv OAuth 2.0 (Official)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('cloud_email');
              setError(null);
            }}
            className={`flex-1 min-h-[44px] py-2 rounded-lg flex items-center justify-center gap-2 transition-all ${
              activeTab === 'cloud_email'
                ? 'surface-elevated text-theme-primary shadow-md'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <Mail className="w-4 h-4" />
            <span>Google &amp; Email</span>
          </button>
        </div>

        {/* Error & Success Banners */}
        {error && (
          <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-start gap-2 animate-in fade-in">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <div>
              <span className="font-semibold">Notice:</span> {error}
            </div>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* TAB 1: DERIV OAUTH 2.0 LOGIN */}
        {activeTab === 'deriv_oauth' && (
          <div className="space-y-4">
            {/* If currently authorized, display connected banner */}
            {isCurrentlyAuthorized && currentDiagnostics.authDetails && (
              <div className="p-3.5 bg-emerald-950/30 border border-emerald-500/30 rounded-xl flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 flex items-center justify-center font-bold text-xs">
                    ✓
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                      <span>Connected: {currentDiagnostics.authDetails.loginid}</span>
                      <span className="px-1.5 py-0.2 bg-emerald-500/20 text-[10px] rounded text-emerald-400 font-mono">
                        {currentDiagnostics.authDetails.is_virtual ? 'DEMO' : 'REAL'}
                      </span>
                    </div>
                    <div className="text-[11px] text-theme-secondary font-mono tabular-nums">
                      Balance: {formatMoney(Number(currentDiagnostics.authDetails.balance || 0), currentDiagnostics.authDetails.currency || 'USD')}{' '}
                      {currentDiagnostics.authDetails.currency || 'USD'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('medium');
                    derivWS.logout();
                    sound.play('toggle');
                  }}
                  className="min-h-[36px] px-2.5 py-1 text-xs surface-elevated hover:bg-rose-950/60 text-theme-primary hover:text-rose-300 border border-theme hover:border-rose-500/40 rounded-lg transition-colors"
                >
                  Disconnect
                </button>
              </div>
            )}

            {/* Waiting for OAuth Popup State */}
            {isOAuthWaiting ? (
              <div className="p-5 surface-muted border border-rose-500/40 rounded-xl text-center space-y-3.5 shadow-xl animate-in fade-in">
                <div className="relative inline-flex items-center justify-center">
                  <span className="w-10 h-10 rounded-full border-2 border-rose-500 border-t-transparent animate-spin inline-block"></span>
                  <div className="absolute w-3.5 h-3.5 rounded-full bg-rose-500"></div>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-100">
                    Awaiting Deriv OAuth Approval in Popup...
                  </h3>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
                    Please log into your official Deriv account in the opened window. Once approved, you
                    will be seamlessly authenticated here without refreshing.
                  </p>
                </div>

                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    onClick={handleLaunchDerivOAuth}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Re-open Popup</span>
                  </button>
                  <button
                    onClick={() => setIsOAuthWaiting(false)}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 text-xs rounded-lg border border-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              /* Premier Deriv OAuth Button */
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={handleLaunchDerivOAuth}
                  disabled={loading}
                  aria-label="Connect Deriv Account"
                  title="Connect Deriv Account (OAuth 2.0)"
                  className="w-full py-3.5 px-4 bg-gradient-to-r from-rose-600 via-rose-500 to-red-600 hover:from-rose-500 hover:to-red-500 active:scale-[0.99] text-white font-bold text-sm rounded-xl transition-all shadow-xl shadow-rose-950/60 flex items-center justify-between group border border-rose-400/30"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center border border-white/20">
                      <ExternalLink className="w-4 h-4 text-white group-hover:rotate-12 transition-transform" />
                    </div>
                    <div className="text-left">
                      <div className="text-sm font-bold flex items-center gap-1.5">
                        <span>Connect Deriv Account</span>
                        <span className="text-[10px] px-1.5 py-0.2 bg-white/20 rounded font-normal">
                          OAuth 2.0
                        </span>
                      </div>
                      <div className="text-[11px] font-normal text-rose-100/80">
                        Official Deriv Callback • Instant Account & Token Sync
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-white/80 group-hover:translate-x-1 transition-transform" />
                </button>

                <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 text-xs text-slate-400 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <p>
                    Connecting via Deriv OAuth grants autonomous subagents authorized execution capabilities for your
                    demo or real balance without storing your password.
                  </p>
                </div>
              </div>
            )}

            {/* Linked Accounts Switcher if available */}
            {linkedAccounts.length > 1 && (
              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2">
                <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-rose-400" />
                  <span>Linked Deriv Accounts ({linkedAccounts.length})</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {linkedAccounts.map((acc) => {
                    const isSelected = currentDiagnostics.authDetails?.loginid === acc.account;
                    return (
                      <button
                        key={acc.account}
                        onClick={() => {
                          derivWS.switchAccount(acc);
                          sound.play('click');
                        }}
                        className={`p-2 rounded-lg text-left text-xs font-mono transition-all border ${
                          isSelected
                            ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <div className="font-bold flex items-center justify-between">
                          <span>{acc.account}</span>
                          <span
                            className={`text-[9px] px-1 rounded ${
                              acc.isVirtual ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {acc.isVirtual ? 'DEMO' : 'REAL'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500">{acc.currency || 'USD'}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Advanced Deriv App ID Config */}
            <div className="border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => setShowAdvancedAppId(!showAdvancedAppId)}
                className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1 transition-colors"
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAdvancedAppId ? 'rotate-180' : ''}`} />
                <span>Advanced: Custom Deriv App ID (Current: {appIdInput})</span>
              </button>

              {showAdvancedAppId && (
                <div className="mt-2.5 p-3 bg-slate-950/80 rounded-xl border border-slate-800 space-y-2 text-xs animate-in fade-in">
                  <label className="block text-[11px] font-semibold text-slate-400">
                    Deriv Application ID (Registered OAuth App)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={appIdInput}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        setAppIdInput(val);
                        localStorage.setItem('deriv_app_id', val);
                      }}
                      placeholder={DEFAULT_DERIV_APP_ID}
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-rose-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setAppIdInput(DEFAULT_DERIV_APP_ID);
                        localStorage.setItem('deriv_app_id', DEFAULT_DERIV_APP_ID);
                      }}
                      className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px]"
                    >
                      Reset Default
                    </button>
                  </div>
                  <label className="block text-[11px] font-semibold text-slate-400 pt-1">
                    OAuth Redirect URL
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={redirectUrlInput}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        setRedirectUrlInput(val);
                        derivWS.setRedirectUrl(val);
                      }}
                      placeholder={DEFAULT_DERIV_REDIRECT_URL}
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-rose-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setRedirectUrlInput(DEFAULT_DERIV_REDIRECT_URL);
                        derivWS.setRedirectUrl(DEFAULT_DERIV_REDIRECT_URL);
                      }}
                      className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px]"
                    >
                      Reset
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Production defaults: App ID {DEFAULT_DERIV_APP_ID} • Redirect {DEFAULT_DERIV_REDIRECT_URL}
                  </p>
                </div>
              )}
            </div>

            {/* Manual Callback Paste Fallback */}
            <div>
              <button
                type="button"
                onClick={() => setShowManualPaste(!showManualPaste)}
                className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1 transition-colors"
              >
                <Key className="w-3.5 h-3.5 text-slate-500" />
                <span>{showManualPaste ? 'Hide manual token import' : 'Popup blocked? Paste callback URL or API token'}</span>
              </button>

              {showManualPaste && (
                <div className="mt-2.5 p-3 bg-slate-950/80 rounded-xl border border-slate-800 space-y-2 text-xs animate-in fade-in">
                  <label className="block text-[11px] font-semibold text-slate-400">
                    Paste OAuth Callback URL or API Token
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualCallbackInput}
                      onChange={(e) => setManualCallbackInput(e.target.value)}
                      placeholder="https://.../auth/deriv/callback?acct1=...&token1=... OR a1-..."
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-rose-500"
                    />
                    <button
                      type="button"
                      onClick={handleParseManualCallback}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-semibold"
                    >
                      Import
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: EMAIL / GOOGLE SIGN IN */}
        {activeTab === 'cloud_email' && (
          <div className="space-y-4">
            <form onSubmit={handleSubmitEmail} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="trader@deriv.com"
                    className="w-full bg-slate-950/70 border border-slate-800 rounded-xl py-2 pl-9 pr-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-slate-950/70 border border-slate-800 rounded-xl py-2 pl-9 pr-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm rounded-xl transition-all shadow-lg shadow-emerald-950/50 flex items-center justify-center gap-2"
              >
                {loading ? (
                  <span className="inline-block animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                ) : isSignUp ? (
                  <>
                    <UserPlus className="w-4 h-4" /> Create Cloud Account
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" /> Sign In with Email
                  </>
                )}
              </button>
            </form>

            <div className="relative my-3">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-800" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-slate-900 px-3 text-slate-500 font-medium">Or continue with</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700/80 active:bg-slate-700 text-slate-200 font-medium text-xs rounded-xl border border-slate-700 transition-all flex items-center justify-center gap-2"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>Google Cloud Identity</span>
            </button>

            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => {
                  setIsSignUp(!isSignUp);
                  setError(null);
                }}
                className="text-xs text-slate-400 hover:text-emerald-400 transition-colors"
              >
                {isSignUp ? 'Already have an account? Sign In' : "Don't have an account yet? Create one"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const AccountModeSwitcher: React.FC = () => {
  const { userProfile, updateAccountMode } = useAuth();
  const isReal = userProfile?.accountMode === 'REAL';

  return (
    <div className="flex items-center gap-1 surface-muted p-1 rounded-xl border border-theme">
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          updateAccountMode('DEMO');
        }}
        className={`min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
          !isReal
            ? 'bg-amber-500/20 border border-amber-500/40 text-amber-300 shadow-sm'
            : 'text-theme-secondary hover:text-theme-primary'
        }`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
        DEMO
      </button>
      <button
        type="button"
        onClick={() => {
          triggerHaptic('medium');
          updateAccountMode('REAL');
        }}
        className={`min-h-[36px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
          isReal
            ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 shadow-sm'
            : 'text-theme-secondary hover:text-theme-primary'
        }`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
        REAL
      </button>
    </div>
  );
};
