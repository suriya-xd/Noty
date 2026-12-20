import { errorText } from "../src/lib/errorText";
import type { DeviceCodeResponse, DeviceTokenResponse } from "../src/platform/types";

/** Noetic's GitHub OAuth app, as in src-tauri/src/github_auth.rs. Not a secret. */
const CLIENT_ID = "Ov23liegRfd4WTYsq3Cf";

type Answer = Record<string, any>;

async function post(url: string, form: Record<string, string>): Promise<Answer> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CLIENT_ID, ...form }).toString(),
    });
  } catch (err) {
    throw new Error(`Couldn't connect to GitHub: ${errorText(err)}`);
  }
  return res.json();
}

const requestToken = (form: Record<string, string>) => post("https://github.com/login/oauth/access_token", form);

const approved = (a: Answer): DeviceTokenResponse => ({
  status: "approved",
  access_token: a.access_token,
  refresh_token: a.refresh_token,
  expires_in: a.expires_in,
  refresh_token_expires_in: a.refresh_token_expires_in,
});

export async function startDeviceFlow(): Promise<DeviceCodeResponse> {
  const a = await post("https://github.com/login/device/code", { scope: "repo,read:user,user:email" });
  if (a.error) throw new Error(`GitHub refused the sign-in request (${a.error}). ${a.error_description ?? ""}`);
  return a as DeviceCodeResponse;
}

export async function pollDeviceToken(deviceCode: string): Promise<DeviceTokenResponse> {
  const a = await requestToken({
    device_code: deviceCode,
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
  });
  if (a.access_token) return approved(a);
  const error_description: string | undefined = a.error_description;
  switch (a.error) {
    case "authorization_pending":
      return { status: "pending", interval: a.interval || 5, error_description };
    case "slow_down":
      return { status: "slow_down", interval: a.interval || 10, error_description };
    case "expired_token":
      return { status: "expired", error_description };
    case "access_denied":
      return { status: "denied", error_description };
    default:
      return { status: "error", error_description: error_description || a.error };
  }
}

export async function refreshToken(token: string): Promise<DeviceTokenResponse> {
  const a = await requestToken({ grant_type: "refresh_token", refresh_token: token.trim() });
  if (a.access_token) return approved(a);
  if (a.error === "bad_refresh_token" || a.error === "unauthorized") {
    return { status: "expired", error_description: a.error_description };
  }
  throw new Error(`GitHub couldn't renew the sign-in (${a.error || "unknown"}).`);
}
