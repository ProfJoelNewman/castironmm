#!/usr/bin/env python3
"""
Monthly Location & Schedule Updater for Cast Iron Men's Meeting.

Updates `data/meeting.json` cleanly (single source of truth) so every installed
phone app and desktop visitor immediately receives the new host church, map pin,
directions links, calendar invite, and optional monthly announcement.

Examples:
  # Switch to a saved venue (e.g., life-fellowship or deland-nazarene):
  python3 scripts/update_meeting.py --venue deland-nazarene

  # Set a brand-new host church for the month:
  python3 scripts/update_meeting.py \
      --name "First Baptist Church" \
      --street "123 Main St" \
      --city "DeLand" \
      --state "Florida" \
      --zip "32720" \
      --notes "Fellowship Hall • Coffee & donuts at 5:45 PM"

  # Override a holiday date for one month (clear next month with --clear-date):
  python3 scripts/update_meeting.py --date 2027-01-21

  # Add or clear a monthly announcement banner:
  python3 scripts/update_meeting.py --announce-title "Steak Night & Testimony" --announce-body "Bring a friend — dinner starts at 6:00 PM!"
  python3 scripts/update_meeting.py --clear-announcement
"""

import argparse
import datetime as dt
import json
from pathlib import Path


DATA_FILE = Path(__file__).resolve().parent.parent / "data" / "meeting.json"


def main() -> int:
    parser = argparse.ArgumentParser(description="Update monthly Cast Iron Men's Meeting details.")
    parser.add_argument("--venue", help="Switch to a saved venue ID from data/meeting.json (e.g. life-fellowship, deland-nazarene)")
    parser.add_argument("--list-venues", action="store_true", help="List all saved venues and exit")
    parser.add_argument("--name", help="Host church / venue name")
    parser.add_argument("--street", help="Street address")
    parser.add_argument("--city", help="City")
    parser.add_argument("--state", help="State (e.g. Florida)")
    parser.add_argument("--zip", dest="zip_code", help="ZIP code")
    parser.add_argument("--notes", help="Optional parking / doors-open note")
    parser.add_argument("--save-venue", help="Also save this new location under the given venue ID for future months")
    parser.add_argument("--date", help="Optional YYYY-MM-DD override date (instead of automatic 3rd Thursday)")
    parser.add_argument("--clear-date", action="store_true", help="Clear override date and return to automatic 3rd Thursday rule")
    parser.add_argument("--start-time", help="Optional 24h start time, e.g. 18:00")
    parser.add_argument("--end-time", help="Optional 24h end time, e.g. 20:00")
    parser.add_argument("--announce-badge", help="Optional announcement eyebrow badge (default: This Month)")
    parser.add_argument("--announce-title", help="Enable announcement banner with this title")
    parser.add_argument("--announce-body", help="Announcement body text")
    parser.add_argument("--clear-announcement", action="store_true", help="Disable the monthly announcement banner")
    parser.add_argument("--resources-url", help="Override Google Drive resources folder URL")
    parser.add_argument("--rsvp-url", help="Override Google Form RSVP URL")
    args = parser.parse_args()

    cfg = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    venues = cfg.setdefault("savedVenues", [])

    if args.list_venues:
        print("Saved venues:")
        for v in venues:
            print(f"  - {v['id']}: {v['name']} ({v['street']}, {v['city']}, {v['state']} {v['zip']})")
        return 0

    loc = cfg["location"]

    if args.venue:
        match = next((v for v in venues if v["id"] == args.venue), None)
        if not match:
            ids = ", ".join(v["id"] for v in venues)
            raise SystemExit(f"Venue '{args.venue}' not found. Available: {ids}")
        for key in ("name", "street", "city", "state", "zip", "notes"):
            if key in match:
                loc[key] = match[key]

    if args.name is not None:
        loc["name"] = args.name
    if args.street is not None:
        loc["street"] = args.street
    if args.city is not None:
        loc["city"] = args.city
    if args.state is not None:
        loc["state"] = args.state
    if args.zip_code is not None:
        loc["zip"] = args.zip_code
    if args.notes is not None:
        loc["notes"] = args.notes

    # Always keep mapQuery synchronized with the updated church & address
    loc["mapQuery"] = f"{loc['name']}, {loc['street']}, {loc['city']}, {loc['state']} {loc['zip']}".strip()

    if args.save_venue:
        new_entry = {
            "id": args.save_venue,
            "name": loc["name"],
            "street": loc["street"],
            "city": loc["city"],
            "state": loc["state"],
            "zip": loc["zip"],
            "notes": loc.get("notes", ""),
        }
        venues[:] = [v for v in venues if v["id"] != args.save_venue] + [new_entry]

    if args.clear_date:
        cfg["schedule"]["overrideDate"] = None
    elif args.date:
        dt.date.fromisoformat(args.date)  # validate YYYY-MM-DD
        cfg["schedule"]["overrideDate"] = args.date

    if args.start_time:
        cfg["schedule"]["startTime"] = args.start_time
    if args.end_time:
        cfg["schedule"]["endTime"] = args.end_time

    if args.clear_announcement:
        cfg["announcement"] = {"enabled": False, "badge": "This Month", "title": "", "body": ""}
    elif args.announce_title or args.announce_body:
        cfg["announcement"]["enabled"] = True
        if args.announce_badge:
            cfg["announcement"]["badge"] = args.announce_badge
        if args.announce_title is not None:
            cfg["announcement"]["title"] = args.announce_title
        if args.announce_body is not None:
            cfg["announcement"]["body"] = args.announce_body

    if args.resources_url:
        cfg["links"]["resourcesUrl"] = args.resources_url
    if args.rsvp_url:
        cfg["links"]["rsvpUrl"] = args.rsvp_url

    cfg["updatedAt"] = dt.date.today().isoformat()
    DATA_FILE.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")

    print("Updated data/meeting.json successfully:")
    print(f"  Host Church: {loc['name']}")
    print(f"  Address:     {loc['street']}, {loc['city']}, {loc['state']} {loc['zip']}")
    print(f"  Date Rule:   {cfg['schedule'].get('overrideDate') or 'Automatic 3rd Thursday'} ({cfg['schedule']['startTime']}–{cfg['schedule']['endTime']})")
    print(f"  Updated At:  {cfg['updatedAt']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
