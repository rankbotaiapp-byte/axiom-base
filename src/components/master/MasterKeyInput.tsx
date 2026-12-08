"use client";

import type { CSSProperties } from "react";

type Props = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
};

/**
 * Owner-key field that password managers leave alone.
 *
 * Chrome ignores `autocomplete="off"` on `type="password"` and will overwrite a
 * pasted key with a saved site password. A text input masked with
 * `-webkit-text-security` is not a password field, so no autofill fires; the
 * ignore attributes cover LastPass, 1Password and Bitwarden.
 */
export function MasterKeyInput({ id = "master-session-token", value, onChange, placeholder, className }: Props) {
  return (
    <input
      type="text"
      name="master-session-token"
      id={id}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      inputMode="text"
      data-lpignore="true"
      data-1p-ignore="true"
      data-bwignore="true"
      data-form-type="other"
      minLength={16}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      style={{ WebkitTextSecurity: "disc" } as CSSProperties}
      className={className ?? "min-h-11 rounded-md border border-white/15 bg-[#050507] px-3 text-sm text-white"}
    />
  );
}

export default MasterKeyInput;
