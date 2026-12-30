import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GoogleLogin } from "@react-oauth/google";
import { Lock, X } from "lucide-react";
import { useAuth, type AuthUser } from "../auth/authContext";

interface SignInModalProps {
  title: string;
  text: string;
  onClose: () => void;
  onSignedIn: (account: AuthUser) => void;
}

// Google sign-in on top of the current page, so the customer does not lose their place.
const SignInModal = ({ title, text, onClose, onSignedIn }: SignInModalProps) => {
  const { loginWithGoogle } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const signIn = async (credential?: string) => {
    if (!credential) {
      setError("Google sign-in failed. Please try again.");
      return;
    }
    try {
      setSigningIn(true);
      setError("");
      onSignedIn(await loginWithGoogle(credential));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed. Please try again.");
      setSigningIn(false);
    }
  };

  return createPortal(
    <div className="signin-overlay" onClick={onClose}>
      <div
        className="signin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="signin-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button ref={closeRef} type="button" className="signin-close" onClick={onClose} aria-label="Close popup">
          <X size={20} />
        </button>

        <span className="signin-icon">
          <Lock size={22} />
        </span>

        <h2 id="signin-modal-title">{title}</h2>
        <p>{text}</p>

        {error && <div className="acct-msg error" role="alert">{error}</div>}

        <div className="signin-google">
          {signingIn ? (
            <span role="status">Signing in with Google…</span>
          ) : (
            <GoogleLogin
              onSuccess={(response) => void signIn(response.credential)}
              onError={() => void signIn()}
              theme="outline"
              size="large"
              width={280}
              text="continue_with"
              shape="rectangular"
            />
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SignInModal;
