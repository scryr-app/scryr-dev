//! Turnstile exchange and short-lived, organization-bound demo sessions.

use super::models::{AuthOrganizationContext, AuthenticatedPrincipal, AuthenticatedRequest};
use actix_web::{HttpRequest, HttpResponse, web};
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, Validation, decode, encode};
use serde::{Deserialize, Serialize};
use std::{env, io, time::Duration};

const LIFETIME: u64 = 30 * 60;
const SITEVERIFY: &str = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

pub(crate) struct Demo {
    organization: String,
    hostname: String,
    secret: String,
    signing_key: String,
    client: reqwest::Client,
}

#[derive(Deserialize)]
struct Challenge {
    token: String,
}

#[derive(Deserialize)]
struct Verification {
    success: bool,
    hostname: Option<String>,
    action: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct Claims {
    exp: u64,
    aud: String,
    sub: uuid::Uuid,
}

fn required(name: &str) -> io::Result<String> {
    env::var(name)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| io::Error::other(format!("Demo mode requires {name}")))
}

impl Demo {
    pub(crate) fn from_env() -> io::Result<Self> {
        let signing_key = required("DEMO_SESSION_SECRET")?;
        let secret = required("TURNSTILE_SECRET_KEY")?;
        if signing_key.len() < 32 || signing_key == secret {
            return Err(io::Error::other(
                "Use an independent DEMO_SESSION_SECRET of at least 32 bytes",
            ));
        }
        Ok(Self {
            organization: required("DEMO_ORG_ID")?,
            hostname: required("TURNSTILE_HOSTNAME")?,
            secret,
            signing_key,
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .map_err(io::Error::other)?,
        })
    }

    fn audience(&self) -> String {
        format!("scryr-demo:{}:{}", self.hostname, self.organization)
    }

    fn issue(&self, verification: &Verification) -> HttpResponse {
        if !verification.success
            || verification.hostname.as_deref() != Some(self.hostname.as_str())
            || verification.action.as_deref() != Some("scryr_demo")
        {
            return HttpResponse::Forbidden().finish();
        }
        let claims = Claims {
            exp: jsonwebtoken::get_current_timestamp() + LIFETIME,
            aud: self.audience(),
            sub: uuid::Uuid::new_v4(),
        };
        let key = EncodingKey::from_secret(self.signing_key.as_bytes());
        let Ok(token) = encode(&Header::default(), &claims, &key) else {
            return HttpResponse::InternalServerError().finish();
        };
        HttpResponse::Ok()
            .insert_header(("Cache-Control", "no-store"))
            .json(serde_json::json!({"token": token, "expiresIn": LIFETIME}))
    }

    pub(super) fn authenticate(&self, request: &HttpRequest) -> Option<AuthenticatedRequest> {
        let token = request
            .headers()
            .get("authorization")?
            .to_str()
            .ok()?
            .strip_prefix("Bearer ")?;
        let mut validation = Validation::new(Algorithm::HS256);
        validation.leeway = 0;
        validation.set_audience(&[self.audience()]);
        validation.set_required_spec_claims(&["exp", "aud", "sub"]);
        let key = DecodingKey::from_secret(self.signing_key.as_bytes());
        let claims = decode::<Claims>(token, &key, &validation).ok()?.claims;
        Some(AuthenticatedRequest::Demo(AuthenticatedPrincipal::new(
            format!("demo-{}", claims.sub),
            AuthOrganizationContext {
                id: self.organization.clone(),
                slug: None,
                role: None,
                permissions: Vec::new(),
            },
        )))
    }
}

pub(crate) fn session_resource() -> actix_web::Resource {
    web::resource("/demo/session")
        .app_data(web::JsonConfig::default().limit(4096))
        .route(web::post().to(exchange))
}

async fn exchange(demo: web::Data<Demo>, challenge: web::Json<Challenge>) -> HttpResponse {
    if challenge.token.trim().is_empty() || challenge.token.len() > 2048 {
        return HttpResponse::BadRequest().finish();
    }
    let response = demo
        .client
        .post(SITEVERIFY)
        .form(&[("secret", &demo.secret), ("response", &challenge.token)])
        .send()
        .await
        .and_then(reqwest::Response::error_for_status);
    let Ok(response) = response else {
        return HttpResponse::ServiceUnavailable().finish();
    };
    let Ok(verification) = response.json::<Verification>().await else {
        return HttpResponse::ServiceUnavailable().finish();
    };
    demo.issue(&verification)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use actix_web::{body::to_bytes, http::StatusCode, test::TestRequest};

    fn visitor() -> Demo {
        Demo {
            organization: "public-demo".into(),
            hostname: "demo.example.org".into(),
            secret: String::new(),
            signing_key: uuid::Uuid::new_v4().to_string(),
            client: reqwest::Client::new(),
        }
    }

    fn verified() -> Verification {
        Verification {
            success: true,
            hostname: Some("demo.example.org".into()),
            action: Some("scryr_demo".into()),
        }
    }

    pub(crate) async fn session() -> Result<(Demo, String), Box<dyn std::error::Error>> {
        let demo = visitor();
        let response = demo.issue(&verified());
        assert_eq!(response.status(), StatusCode::OK);
        let body = to_bytes(response.into_body())
            .await
            .map_err(|_| "missing body")?;
        let json: serde_json::Value = serde_json::from_slice(&body)?;
        assert_eq!(json["expiresIn"], LIFETIME);
        Ok((demo, json["token"].as_str().ok_or("missing token")?.into()))
    }

    #[actix_web::test]
    async fn challenge_must_match_and_session_is_scoped() -> Result<(), Box<dyn std::error::Error>>
    {
        let (mut demo, token) = session().await?;
        for invalid in [
            Verification {
                success: false,
                ..verified()
            },
            Verification {
                action: None,
                ..verified()
            },
            Verification {
                hostname: Some("other.example.org".into()),
                ..verified()
            },
        ] {
            assert_eq!(demo.issue(&invalid).status(), StatusCode::FORBIDDEN);
        }
        let request = |value: &str| {
            TestRequest::default()
                .insert_header(("authorization", format!("Bearer {value}")))
                .insert_header(("x-scryr-clerk-org-id", "private"))
                .to_http_request()
        };
        let auth = demo
            .authenticate(&request(&token))
            .ok_or("expected session")?;
        let context = auth.manifest_request_context()?;
        assert_eq!(context.clerk_org_id, "public-demo");
        assert_eq!(context.clerk_org_permissions, Vec::<String>::new());
        let expired = Claims {
            exp: jsonwebtoken::get_current_timestamp() - 1,
            aud: demo.audience(),
            sub: uuid::Uuid::new_v4(),
        };
        let key = EncodingKey::from_secret(demo.signing_key.as_bytes());
        let expired = encode(&Header::default(), &expired, &key)?;
        assert!(demo.authenticate(&request(&expired)).is_none());
        assert!(visitor().authenticate(&request(&token)).is_none());
        demo.organization = "private".into();
        assert!(demo.authenticate(&request(&token)).is_none());
        Ok(())
    }
}
