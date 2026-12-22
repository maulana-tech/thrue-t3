//! Scheduled payments. A contract cannot wake itself, so a runner (the owner's own client, or an agent the owner allowed
//! to call `run-due`) asks for what is due. Every run is a fresh guard-action against the policy, sanctions list and
//! daily totals of that moment, and its request_id comes from the schedule and the due time, so running twice decides
//! once.

use serde::{Deserialize, Serialize};
use serde_json::json;

use super::rules::{Decision, Line, Purpose};
use super::{check_payment, guard, GuardInput};
use crate::audit::{entry, record};
use crate::core::{caller, is_sponsor, maps, owner, parse, read, refuse, reply, storage, write, Caller, Host, Reply, SPONSORED};

pub const MAX_SCHEDULES: usize = 50;
/// Due runs handled by one `run-due` call; the rest wait for the next call.
pub const MAX_RUNS: usize = 10;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Every {
    Once,
    Daily,
    Weekly,
    Monthly,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LastRun {
    pub at: u64,
    pub due_at: u64,
    pub request_id: String,
    pub decision: Decision,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Schedule {
    pub id: String,
    pub name: String,
    pub purpose: Purpose,
    pub currency: String,
    pub lines: Vec<Line>,
    pub every: Every,
    /// For monthly runs: the day of the month of the first due time.
    pub day_of_month: u32,
    /// The next due time (unix seconds), or None when a one-off has run or the end has passed.
    pub next_at: Option<u64>,
    /// No run is due after this.
    pub end_at: Option<u64>,
    pub paused: bool,
    pub runs: u32,
    pub last_run: Option<LastRun>,
    pub created_at: u64,
    pub updated_at: u64,
}

fn key(subject: &str, id: &str) -> String {
    format!("{subject}:{id}")
}

fn valid_id(id: &str) -> bool {
    (3..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Days since 1970-01-01 to (year, month 1-12, day 1-31). Howard Hinnant's civil-from-days.
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let mp = i64::from(if m > 2 { m - 3 } else { m + 9 });
    let doy = (153 * mp + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn days_in_month(y: i64, m: u32) -> u32 {
    let next = if m == 12 { days_from_civil(y + 1, 1, 1) } else { days_from_civil(y, m + 1, 1) };
    (next - days_from_civil(y, m, 1)) as u32
}

/// `YYYY-MM-DD` in UTC.
pub fn date(at: u64) -> String {
    let (y, m, d) = civil((at / 86_400) as i64);
    format!("{y:04}-{m:02}-{d:02}")
}

/// The due time after `at`. Monthly keeps the day of the month, or the month's last day when it is shorter: a schedule
/// started on the 31st runs on 28 or 29 February and on the 31st again in March.
pub fn advance(at: u64, every: Every, anchor_day: u32) -> Option<u64> {
    match every {
        Every::Once => None,
        Every::Daily => Some(at + 86_400),
        Every::Weekly => Some(at + 7 * 86_400),
        Every::Monthly => {
            let secs = at % 86_400;
            let (y, m, _) = civil((at / 86_400) as i64);
            let (y, m) = if m == 12 { (y + 1, 1) } else { (y, m + 1) };
            let d = anchor_day.min(days_in_month(y, m));
            Some(days_from_civil(y, m, d) as u64 * 86_400 + secs)
        }
    }
}

fn load(h: &impl Host, subject: &str, id: &str) -> Result<Option<Schedule>, String> {
    let Some(b) = read(h, maps::SCHEDULES, &key(subject, id))?.filter(|b| b != b"null") else { return Ok(None) };
    serde_json::from_slice(&b).map(Some).map_err(|_| storage(h, "decode", maps::SCHEDULES))
}

fn all(h: &impl Host, subject: &str) -> Result<Vec<Schedule>, String> {
    let prefix = format!("{subject}:");
    // deleted schedules stay as `null` rows (the store has no delete), so read past them
    let rows = h.scan(maps::SCHEDULES, &prefix, &format!("{prefix}~"), 1000).map_err(|_| storage(h, "scan", maps::SCHEDULES))?;
    Ok(rows.into_iter().filter_map(|(_, v)| serde_json::from_slice::<Option<Schedule>>(&v).ok().flatten()).collect())
}

fn audit(h: &impl Host, c: &Caller, action: &str, id: &str, outcome: &str) -> Result<String, String> {
    let mut e = entry(h, c, action);
    e.outcome = outcome.into();
    record(h, c, &format!("schedule-{id}-{}", h.seq()), e)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SetInput {
    id: String,
    name: String,
    purpose: Purpose,
    currency: String,
    lines: Vec<Line>,
    every: Every,
    /// The first due time.
    start_at: u64,
    #[serde(default)]
    end_at: Option<u64>,
    #[serde(default)]
    paused: bool,
}

/// Creates or replaces a schedule. Only the owner can: an agent may run what is due, never decide what that is.
pub fn schedule_set(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: SetInput = parse(input)?;
    if !valid_id(&req.id) {
        return Err(refuse("invalid_input", "id must be 3 to 40 lowercase letters, digits or dashes"));
    }
    let name = req.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
        return Err(refuse("invalid_input", "name must have 1 to 80 characters"));
    }
    if req.purpose == Purpose::Agent {
        return Err(refuse("invalid_input", "purpose must be vendor, invoice or payroll"));
    }
    if req.end_at.is_some_and(|e| e < req.start_at) {
        return Err(refuse("invalid_input", "end_at is before start_at"));
    }
    // the same checks as a payment, with a placeholder request_id and reference
    let checked = check_payment(GuardInput {
        request_id: "schedule-check".into(),
        purpose: req.purpose,
        reference: Some(format!("{}:check", req.id)),
        currency: req.currency,
        lines: req.lines,
    })?;
    let now = h.now();
    let existing = load(h, &c.subject, &req.id)?;
    if existing.is_none() && all(h, &c.subject)?.len() >= MAX_SCHEDULES {
        return Err(refuse("too_many", "at most 50 schedules"));
    }
    let schedule = Schedule {
        id: req.id,
        name,
        purpose: checked.purpose,
        currency: checked.currency,
        lines: checked.lines,
        every: req.every,
        day_of_month: civil((req.start_at / 86_400) as i64).2,
        next_at: Some(req.start_at),
        end_at: req.end_at,
        paused: req.paused,
        runs: existing.as_ref().map_or(0, |s| s.runs),
        last_run: existing.as_ref().and_then(|s| s.last_run.clone()),
        created_at: existing.as_ref().map_or(now, |s| s.created_at),
        updated_at: now,
    };
    write(h, maps::SCHEDULES, &key(&c.subject, &schedule.id), &schedule)?;
    audit(h, &c, "schedule_set", &schedule.id, if existing.is_some() { "updated" } else { "created" })?;
    reply(&json!({ "schedule": schedule, "custom": { "tt_op": "schedule_set" } }))
}

pub fn schedule_list(h: &impl Host, _input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let mut list = all(h, &c.subject)?;
    list.sort_by_key(|s| (s.next_at.is_none(), s.next_at, s.id.clone()));
    reply(&json!({ "schedules": list, "now": h.now() }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdInput {
    id: String,
}

/// A deleted schedule's past runs stay in the decisions and the history.
pub fn schedule_delete(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = owner(h)?;
    let req: IdInput = parse(input)?;
    if load(h, &c.subject, &req.id)?.is_none() {
        return Err(refuse("not_found", "there is no such schedule"));
    }
    h.put(maps::SCHEDULES, &key(&c.subject, &req.id), b"null").map_err(|_| storage(h, "write", maps::SCHEDULES))?;
    audit(h, &c, "schedule_delete", &req.id, "deleted")?;
    reply(&json!({ "deleted": req.id }))
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct RunInput {
    #[serde(default)]
    limit: Option<usize>,
}

/// Decides every due run, oldest first, up to `limit`. A runner that missed several periods catches up one call at a
/// time, and each run is checked on its own.
pub fn run_due(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let c = caller(h)?;
    let req: RunInput = parse(input)?;
    let limit = req.limit.unwrap_or(MAX_RUNS).clamp(1, MAX_RUNS);
    let now = h.now();
    let mut due: Vec<Schedule> = all(h, &c.subject)?.into_iter().filter(|s| !s.paused && s.next_at.is_some_and(|t| t <= now)).collect();
    due.sort_by_key(|s| s.next_at);
    let mut runs = Vec::new();
    for mut s in due {
        while runs.len() < limit {
            let Some(due_at) = s.next_at.filter(|t| *t <= now) else { break };
            if s.end_at.is_some_and(|e| due_at > e) {
                s.next_at = None;
                break;
            }
            let request_id = format!("sch-{}-{due_at}", s.id);
            let payment = GuardInput {
                request_id: request_id.clone(),
                purpose: s.purpose,
                reference: Some(format!("{}:{}", s.id, date(due_at))),
                currency: s.currency.clone(),
                lines: s.lines.clone(),
            };
            let (receipt, _) = guard(h, &c, payment)?;
            let (decision, reason) = (receipt.decision, receipt.reason.clone());
            s.runs += 1;
            s.last_run = Some(LastRun { at: now, due_at, request_id: request_id.clone(), decision, reason: reason.clone() });
            s.next_at = advance(due_at, s.every, s.day_of_month).filter(|t| s.end_at.is_none_or(|e| *t <= e));
            runs.push(json!({ "schedule_id": s.id, "due_at": due_at, "request_id": request_id, "decision": decision, "reason": reason }));
        }
        s.updated_at = now;
        write(h, maps::SCHEDULES, &key(&c.subject, &s.id), &s)?;
        if runs.len() >= limit {
            break;
        }
    }
    let pending = all(h, &c.subject)?.iter().filter(|s| !s.paused && s.next_at.is_some_and(|t| t <= now)).count();
    let allowed = runs.iter().filter(|r| r["decision"] == json!(Decision::Allowed)).count();
    reply(&json!({ "runs": runs, "still_due": pending, "custom": { "tt_op": "run_due", "runs": runs.len().to_string(), "allowed": allowed.to_string() } }))
}

/// Rows read per `due-users` call. A tenant with more schedule rows than this needs paging, which is not built yet.
const DUE_SCAN: u32 = 1000;

/// The sponsored users with a schedule that is due now, for the runner to call `run-due` for. Only the sponsor may ask,
/// and it learns ids only: no names, amounts or counterparties.
pub fn due_users(h: &impl Host, input: Option<&[u8]>) -> Reply {
    let _: RunInput = parse(input)?;
    if !is_sponsor(h)? {
        return Err(refuse("not_sponsor", "only the operator's server may ask this"));
    }
    let now = h.now();
    let marker = hex::encode([SPONSORED]);
    let rows = h.scan(maps::SCHEDULES, &marker, &format!("{marker}~"), DUE_SCAN).map_err(|_| storage(h, "scan", maps::SCHEDULES))?;
    let mut users: Vec<String> = Vec::new();
    for (k, v) in &rows {
        // a T3N DID can start with ff too; a sponsored subject is the only one 42 hex long
        let Some((subject, _)) = k.split_once(':').filter(|(s, _)| s.len() == 42) else { continue };
        let Ok(Some(s)) = serde_json::from_slice::<Option<Schedule>>(v) else { continue };
        let user = subject[2..].to_string();
        if !s.paused && s.next_at.is_some_and(|t| t <= now) && !users.contains(&user) {
            users.push(user);
        }
    }
    reply(&json!({ "users": users, "complete": rows.len() < DUE_SCAN as usize }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const JAN_31: u64 = 1_769_817_600; // 2026-01-31 00:00 UTC

    #[test]
    fn calendar() {
        assert_eq!(date(0), "1970-01-01");
        assert_eq!(date(JAN_31), "2026-01-31");
        assert_eq!(date(JAN_31 + 3600), "2026-01-31");
        for (y, m, d) in [(2024, 2, 29), (2000, 3, 1), (2026, 12, 31), (1970, 1, 1)] {
            assert_eq!(civil(days_from_civil(y, m, d)), (y, m, d));
        }
        assert_eq!(days_in_month(2024, 2), 29);
        assert_eq!(days_in_month(2026, 2), 28);
    }

    #[test]
    fn monthly_keeps_the_day_or_the_last_day() {
        let feb = advance(JAN_31 + 3600, Every::Monthly, 31).unwrap();
        assert_eq!((date(feb), feb % 86_400), ("2026-02-28".into(), 3600));
        assert_eq!(date(advance(feb, Every::Monthly, 31).unwrap()), "2026-03-31");
        assert_eq!(date(advance(JAN_31, Every::Weekly, 31).unwrap()), "2026-02-07");
        assert_eq!(advance(JAN_31, Every::Once, 31), None);
        let dec = days_from_civil(2026, 12, 15) as u64 * 86_400;
        assert_eq!(date(advance(dec, Every::Monthly, 15).unwrap()), "2027-01-15");
    }
}
