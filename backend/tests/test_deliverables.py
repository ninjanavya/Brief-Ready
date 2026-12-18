import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import analysis  # noqa: E402
import deliverables  # noqa: E402
import main  # noqa: E402
from rate_limiter import ai_rate_limiter  # noqa: E402


def _make_finding(
    requirement: str,
    classification: str,
    supporting_quote: str | None,
    explanation: str = "Extracted finding.",
) -> analysis.RequirementFinding:
    return analysis.RequirementFinding(
        requirement=requirement,
        classification=classification,
        supporting_quote=supporting_quote,
        explanation=explanation,
    )


class DeliverablesReliabilityTests(unittest.TestCase):
    """Regression tests for category-scoped auth, citations, page names, and adversarial cases."""

    CASE_A_REQUEST = (
        "Build a single-page portfolio website with an About section, "
        "a project gallery, and a contact form."
    )
    CASE_A_FINDINGS = [
        _make_finding("Build a website", "Confirmed", "website"),
        _make_finding("Single-page structure", "Unclear", "single-page"),
        _make_finding("Portfolio content type", "Confirmed", "portfolio"),
        _make_finding("About section", "Confirmed", "About section"),
        _make_finding("Project gallery", "Confirmed", "project gallery"),
        _make_finding("Contact form", "Confirmed", "contact form"),
        _make_finding("Target audience", "Missing", None),
        _make_finding("Visual design and branding", "Missing", None),
        _make_finding("Technology stack and CMS", "Missing", None),
        _make_finding("Project timeline and budget", "Missing", None),
    ]

    CASE_B_REQUEST = (
        "Build a modern portfolio website to showcase my work and let potential clients reach out."
    )
    CASE_B_FINDINGS = [
        _make_finding("Build a portfolio website", "Confirmed", "portfolio website"),
        _make_finding("Showcase work on the website", "Confirmed", "showcase my work"),
        _make_finding(
            "Enable potential clients to reach out",
            "Confirmed",
            "let potential clients reach out",
        ),
        _make_finding("Modern design aesthetic", "Unclear", "modern"),
        _make_finding("Specific contact mechanism or method", "Missing", None),
        _make_finding("Target audience details", "Missing", None),
        _make_finding("Specific pages, content, and structure", "Missing", None),
        _make_finding("Branding, assets, and design system", "Missing", None),
        _make_finding("Technology stack, CMS, and hosting", "Missing", None),
    ]

    def test_case_a_exact_audit_failures_downgraded_even_when_unresolved_deps_omitted(self):
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Portfolio Website Core Build",
                        "description": "Build the portfolio website connecting the requested sections.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed), Portfolio content type (Confirmed)",
                    },
                    {
                        "title": "About Section Content and Layout",
                        "description": (
                            "Design and layout the About section to present the portfolio "
                            "owner's background and professional summary."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "About section (Confirmed)",
                    },
                    {
                        "title": "Project Gallery Display",
                        "description": (
                            "Implement the project gallery component to showcase portfolio items, "
                            "noting that specific item details and categorization require content inputs."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Project gallery (Confirmed) and Portfolio content type (Confirmed)",
                    },
                    {
                        "title": "Contact Form Component",
                        "description": (
                            "Implement the contact form interface for visitor inquiries, "
                            "with backend submission handling."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Contact form (Confirmed)",
                    },
                    {
                        "title": "Launch Readiness and Final Quality Review",
                        "description": (
                            "Perform baseline checks across responsiveness, browser compatibility, "
                            "and final review prior to releasing the portfolio site."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Baseline necessity for portfolio website delivery",
                    },
                    {
                        "title": "Single-Page Site Architecture",
                        "description": "Define scroll behavior for the website sections.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Single-page structure (Unclear finding) and Build a website (Confirmed)",
                    },
                ]
            }
        )

        with patch.object(
            deliverables,
            "generate_structured_json",
            return_value=(raw_payload, "gemini-2.5-flash"),
        ):
            result = deliverables.generate_deliverables(
                deliverables.DeliverablesRequest(
                    project_request=self.CASE_A_REQUEST,
                    findings=self.CASE_A_FINDINGS,
                )
            )

        by_title = {item.title: item for item in result.deliverables}
        self.assertEqual(by_title["Portfolio Website Core Build"].status, "Confirmed")
        self.assertFalse(by_title["Portfolio Website Core Build"].requires_confirmation)

        for downgraded_title in (
            "About Section Content and Layout",
            "Project Gallery Display",
            "Contact Form Component",
            "Launch Readiness and Final Quality Review",
            "Single-Page Site Architecture",
        ):
            item = by_title[downgraded_title]
            self.assertEqual(item.status, "Requires Confirmation", downgraded_title)
            self.assertTrue(item.requires_confirmation, downgraded_title)

    def test_case_b_exact_audit_failures_downgraded_even_when_missing_dep_omitted(self):
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Portfolio Website Core Build",
                        "description": "Build a portfolio website to showcase work and let clients reach out.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a portfolio website",
                    },
                    {
                        "title": "Work Showcase Capability",
                        "description": "Include a section on the website to showcase work.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Showcase work on the website",
                    },
                    {
                        "title": "Portfolio Website Core Structure",
                        "description": (
                            "Establish the foundational pages and structural layout "
                            "required for the portfolio website."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a portfolio website",
                    },
                    {
                        "title": "Client Contact Capability",
                        "description": "Allow potential clients to reach out via the site.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": (
                            "Enable potential clients to reach out and "
                            "Specific contact mechanism or method"
                        ),
                    },
                    {
                        "title": "Deployment and Launch Readiness",
                        "description": "Prepare the site for public launch.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Baseline necessity for website delivery",
                    },
                ]
            }
        )

        with patch.object(
            deliverables,
            "generate_structured_json",
            return_value=(raw_payload, "gemini-2.5-flash"),
        ):
            result = deliverables.generate_deliverables(
                deliverables.DeliverablesRequest(
                    project_request=self.CASE_B_REQUEST,
                    findings=self.CASE_B_FINDINGS,
                )
            )

        by_title = {item.title: item for item in result.deliverables}
        for confirmed_title in ("Portfolio Website Core Build", "Work Showcase Capability"):
            self.assertEqual(by_title[confirmed_title].status, "Confirmed")
            self.assertFalse(by_title[confirmed_title].requires_confirmation)

        for downgraded_title in (
            "Portfolio Website Core Structure",
            "Client Contact Capability",
            "Deployment and Launch Readiness",
        ):
            item = by_title[downgraded_title]
            self.assertEqual(item.status, "Requires Confirmation", downgraded_title)
            self.assertTrue(item.requires_confirmation, downgraded_title)

    def test_arbitrary_domain_and_common_words_never_authorize_hosting_backend_or_integrations(self):
        request = "Build a dental clinic portal and a bakery shop site showing our menu."
        findings = [
            _make_finding("Dental clinic portal", "Confirmed", "dental clinic"),
            _make_finding("Bakery shop site", "Confirmed", "bakery shop"),
            _make_finding("Show our menu", "Confirmed", "our menu"),
            _make_finding("Build a website", "Confirmed", "portal"),
            # Intentionally omit Hosting/Backend/Integrations from Missing to verify guard.
            _make_finding("Target audience", "Missing", None),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Dental Clinic Cloud Hosting",
                        "description": "Configure cloud hosting and deploy the dental clinic portal.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Dental clinic portal (Confirmed)",
                    },
                    {
                        "title": "Bakery Shop Backend Service",
                        "description": "Build the backend server and database for the bakery shop.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Bakery shop site (Confirmed)",
                    },
                    {
                        "title": "Our Menu Integrations",
                        "description": "Add third-party integrations for our menu sync.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Show our menu (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        for item in result.deliverables:
            self.assertEqual(item.status, "Requires Confirmation", item.title)
            self.assertTrue(item.requires_confirmation, item.title)

        # Also verify two-argument compatibility mode blocks the same leak.
        two_arg_result = deliverables.validate_deliverables_response(raw_payload, request)
        for item in two_arg_result.deliverables:
            self.assertEqual(item.status, "Requires Confirmation", item.title)
            self.assertTrue(item.requires_confirmation, item.title)

    def test_postgresql_alone_authorizes_database_only_not_stripe_backend_or_hosting(self):
        request = "Build an inventory tracker with PostgreSQL."
        findings = [
            _make_finding("PostgreSQL support", "Confirmed", "PostgreSQL"),
            # Intentionally omit Hosting/Integrations/Backend from Missing.
            _make_finding("Target audience", "Missing", None),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "PostgreSQL Database Setup",
                        "description": "Configure the PostgreSQL database schema.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "PostgreSQL (Confirmed)",
                    },
                    {
                        "title": "PostgreSQL Stripe Integration",
                        "description": "Add third-party integrations for Stripe payments and PostgreSQL.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "PostgreSQL (Confirmed)",
                    },
                    {
                        "title": "PostgreSQL Cloud Hosting",
                        "description": "Deploy PostgreSQL to cloud hosting.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "PostgreSQL (Confirmed)",
                    },
                    {
                        "title": "PostgreSQL Backend API",
                        "description": "Build the backend server and REST API for PostgreSQL.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "PostgreSQL (Confirmed)",
                    },
                    {
                        "title": "MongoDB Database Setup",
                        "description": "Configure the MongoDB database.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "PostgreSQL (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        by_title = {item.title: item for item in result.deliverables}
        self.assertEqual(by_title["PostgreSQL Database Setup"].status, "Confirmed")
        self.assertFalse(by_title["PostgreSQL Database Setup"].requires_confirmation)

        for rejected in (
            "PostgreSQL Stripe Integration",
            "PostgreSQL Cloud Hosting",
            "PostgreSQL Backend API",
            "MongoDB Database Setup",
        ):
            self.assertEqual(by_title[rejected].status, "Requires Confirmation", rejected)
            self.assertTrue(by_title[rejected].requires_confirmation, rejected)

    def test_explicit_tech_platforms_and_punctuation_variants_authorized_strictly_by_category(self):
        request = (
            "Build an app with PostgreSQL-backed storage, MySQL, Supabase, FastAPI, .NET, C#, "
            "Node.js backend, Stripe payment integration, and deploy on Heroku, Fly.io, and Cloudflare."
        )
        findings = [
            _make_finding("PostgreSQL support", "Confirmed", "PostgreSQL-backed"),
            _make_finding("MySQL support", "Confirmed", "MySQL"),
            _make_finding("Supabase database", "Confirmed", "Supabase"),
            _make_finding("FastAPI support", "Confirmed", "FastAPI"),
            _make_finding(".NET backend", "Confirmed", ".NET"),
            _make_finding("C# support", "Confirmed", "C#"),
            _make_finding("Node.js backend", "Confirmed", "Node.js backend"),
            _make_finding("Stripe payment integration", "Confirmed", "Stripe payment integration"),
            _make_finding("Heroku platform", "Confirmed", "Heroku"),
            _make_finding("Fly.io platform", "Confirmed", "Fly.io"),
            _make_finding("Cloudflare platform", "Confirmed", "Cloudflare"),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "PostgreSQL Database Setup",
                        "description": "Set up PostgreSQL-backed database storage.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "PostgreSQL support (Confirmed)",
                    },
                    {
                        "title": "MySQL Database Support",
                        "description": "Configure the MySQL database.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "MySQL support (Confirmed)",
                    },
                    {
                        "title": "Supabase Database Setup",
                        "description": "Configure the Supabase database.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Supabase database (Confirmed)",
                    },
                    {
                        "title": "Supabase Backend Service",
                        "description": "Build custom backend server logic on Supabase.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Supabase database (Confirmed)",
                    },
                    {
                        "title": "FastAPI Backend Service",
                        "description": "Build the FastAPI backend.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "FastAPI (Confirmed)",
                    },
                    {
                        "title": ".NET Backend Service",
                        "description": "Implement the ASP.NET backend.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": ".NET backend (Confirmed)",
                    },
                    {
                        "title": "C# Backend Service",
                        "description": "Implement the C# backend.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "C# (Confirmed)",
                    },
                    {
                        "title": "Node.js Backend Service",
                        "description": "Implement the Node.js backend.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Node.js backend (Confirmed)",
                    },
                    {
                        "title": "Stripe Payment Integration",
                        "description": "Configure Stripe payment integration.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Stripe payment integration (Confirmed)",
                    },
                    {
                        "title": "HubSpot CRM Integration",
                        "description": "Configure third-party integration for HubSpot CRM.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Stripe payment integration (Confirmed)",
                    },
                    {
                        "title": "Heroku Hosting & Deployment",
                        "description": "Configure Heroku hosting and deploy the app.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Heroku (Confirmed)",
                    },
                    {
                        "title": "Fly.io Deployment",
                        "description": "Deploy application to Fly.io.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Fly.io (Confirmed)",
                    },
                    {
                        "title": "Cloudflare Hosting Setup",
                        "description": "Configure Cloudflare hosting.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Cloudflare (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        by_title = {item.title: item for item in result.deliverables}

        for confirmed_title in (
            "PostgreSQL Database Setup",
            "MySQL Database Support",
            "Supabase Database Setup",
            "FastAPI Backend Service",
            ".NET Backend Service",
            "C# Backend Service",
            "Node.js Backend Service",
            "Stripe Payment Integration",
            "Heroku Hosting & Deployment",
            "Fly.io Deployment",
            "Cloudflare Hosting Setup",
        ):
            self.assertEqual(by_title[confirmed_title].status, "Confirmed", confirmed_title)
            self.assertFalse(by_title[confirmed_title].requires_confirmation, confirmed_title)

        for rejected_title in ("Supabase Backend Service", "HubSpot CRM Integration"):
            self.assertEqual(
                by_title[rejected_title].status,
                "Requires Confirmation",
                rejected_title,
            )
            self.assertTrue(by_title[rejected_title].requires_confirmation, rejected_title)

    def test_confirmed_quote_aliases_reject_baseline_assumptions_and_unrelated_prose(self):
        request = "Build a portfolio website with an About section, a project gallery, and a contact form."
        findings = [
            _make_finding("Build a website", "Confirmed", "website"),
            _make_finding("One-page website structure", "Unclear", "one-page website"),
            _make_finding("About section inclusion", "Confirmed", "About section"),
            _make_finding("Project gallery inclusion", "Confirmed", "project gallery"),
            _make_finding("Contact form mechanism", "Confirmed", "contact form"),
            _make_finding("About section content detail", "Confirmed", "About section content"),
            _make_finding("Content", "Missing", None),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "About Section",
                        "description": "Include an About section on the site.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "About section (Confirmed)",
                    },
                    {
                        "title": "Project Gallery",
                        "description": "Include a project gallery.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Project gallery (Confirmed)",
                    },
                    {
                        "title": "Contact Form",
                        "description": "Include a contact form.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Contact form (Confirmed)",
                    },
                    {
                        "title": "About Content",
                        "description": "Include the requested About section content.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "About section content (Confirmed)",
                    },
                    {
                        "title": "Baseline Launch Readiness",
                        "description": "Prepare site for release.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Baseline launch readiness for About section",
                    },
                    {
                        "title": "Unresolved Assumption Scope",
                        "description": "Scope item with assumption.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Unresolved scope assumption around About section",
                    },
                    {
                        "title": "Unrelated Prose Quote Mention",
                        "description": "Include requested feature.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "General industry best practice mentioning About section",
                    },
                    {
                        # Ambiguous quote ("website" overlaps Unclear "one-page website").
                        "title": "Ambiguous Website Item",
                        "description": "Deliver website shell.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "website",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        by_title = {item.title: item for item in result.deliverables}

        for ok_title in ("About Section", "Project Gallery", "Contact Form", "About Content"):
            self.assertEqual(by_title[ok_title].status, "Confirmed", ok_title)
            self.assertFalse(by_title[ok_title].requires_confirmation, ok_title)

        for rejected_title in (
            "Baseline Launch Readiness",
            "Unresolved Assumption Scope",
            "Unrelated Prose Quote Mention",
            "Ambiguous Website Item",
        ):
            self.assertEqual(
                by_title[rejected_title].status,
                "Requires Confirmation",
                rejected_title,
            )
            self.assertTrue(by_title[rejected_title].requires_confirmation, rejected_title)

    def test_singular_confirmed_pages_authorize_exact_plural_only_not_extra_pages_or_nav(self):
        request = "Build a website with an About page and a Contact page."
        findings = [
            _make_finding("Build a website", "Confirmed", "website"),
            _make_finding("About page", "Confirmed", "About page"),
            _make_finding("Contact page", "Confirmed", "Contact page"),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "About and Contact Pages",
                        "description": "Implement the About and Contact pages.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "About page (Confirmed), Contact page (Confirmed)",
                    },
                    {
                        "title": "About, Services, and Contact Pages",
                        "description": "Implement the About, Services, and Contact pages.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "About page (Confirmed), Contact page (Confirmed)",
                    },
                    {
                        "title": "About and Contact Pages Navigation",
                        "description": "Build the About and Contact pages with a navigation menu.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "About page (Confirmed), Contact page (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        by_title = {item.title: item for item in result.deliverables}

        self.assertEqual(by_title["About and Contact Pages"].status, "Confirmed")
        self.assertFalse(by_title["About and Contact Pages"].requires_confirmation)

        for rejected_title in (
            "About, Services, and Contact Pages",
            "About and Contact Pages Navigation",
        ):
            self.assertEqual(
                by_title[rejected_title].status,
                "Requires Confirmation",
                rejected_title,
            )
            self.assertTrue(by_title[rejected_title].requires_confirmation, rejected_title)

    def test_unsupported_design_pages_navigation_email_and_analytics_caught(self):
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Portfolio Design",
                        "description": "Create the portfolio design for the website.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                    {
                        "title": "Website pages and navigation",
                        "description": "Set up website pages and navigation structure.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                    {
                        "title": "Contact Email Notifications",
                        "description": "Send email notifications on contact form submit.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Contact form (Confirmed)",
                    },
                    {
                        "title": "Visitor Analytics Tracking",
                        "description": "Add analytics and tracking for page views.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=self.CASE_A_REQUEST,
            findings=self.CASE_A_FINDINGS,
        )
        for item in result.deliverables:
            self.assertEqual(item.status, "Requires Confirmation", item.title)
            self.assertTrue(item.requires_confirmation, item.title)

    def test_explicitly_confirmed_design_pages_navigation_email_and_analytics_remain_confirmed(self):
        explicit_request = (
            "Build a 5-page portfolio website with portfolio design, navigation menu, "
            "a contact form that sends email notifications, analytics tracking, and a missing items alert (Missing items log)."
        )
        explicit_findings = [
            _make_finding("5-page portfolio website", "Confirmed", "5-page portfolio website"),
            _make_finding("Portfolio design", "Confirmed", "portfolio design"),
            _make_finding("Navigation menu", "Confirmed", "navigation menu"),
            _make_finding("Contact form email notifications", "Confirmed", "email notifications"),
            _make_finding("Analytics tracking", "Confirmed", "analytics tracking"),
            _make_finding(
                "Display missing items alert (Missing items log)",
                "Confirmed",
                "missing items alert (Missing items log)",
            ),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Portfolio Design",
                        "description": "Create the portfolio design.",
                        "status": "Confirmed",
                        "requires_confirmation": True,  # Intentionally mismatched to verify sync.
                        "based_on": "Portfolio design (Confirmed)",
                    },
                    {
                        "title": "Website pages and navigation",
                        "description": "Build the 5 pages and navigation menu.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "5-page portfolio website (Confirmed), Navigation menu (Confirmed)",
                    },
                    {
                        "title": "Contact Email Notifications",
                        "description": "Send email notifications on contact form submit.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Contact form email notifications (Confirmed)",
                    },
                    {
                        "title": "Visitor Analytics Tracking",
                        "description": "Configure analytics tracking.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Analytics tracking (Confirmed)",
                    },
                    {
                        "title": "Missing Items Alert Log",
                        "description": "Display the missing items alert.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Display missing items alert (Missing items log) (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=explicit_request,
            findings=explicit_findings,
        )
        for item in result.deliverables:
            self.assertEqual(item.status, "Confirmed", item.title)
            self.assertFalse(item.requires_confirmation, item.title)

    def test_empty_findings_and_two_arg_and_api_contract_and_quote_validation(self):
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Portfolio Core",
                        "description": "Build portfolio website.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                    {
                        "title": "portfolio core",
                        "description": "Duplicate title should be skipped.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                ]
            }
        )

        # Empty findings=[] must conservatively downgrade Confirmed items.
        empty_findings_res = deliverables.validate_deliverables_response(
            raw_payload,
            self.CASE_A_REQUEST,
            findings=[],
        )
        self.assertEqual(len(empty_findings_res.deliverables), 1)
        self.assertEqual(empty_findings_res.deliverables[0].status, "Requires Confirmation")
        self.assertTrue(empty_findings_res.deliverables[0].requires_confirmation)

        # Two-argument compatibility mode (findings=None).
        parsed = deliverables.validate_deliverables_response(raw_payload, self.CASE_A_REQUEST)
        self.assertEqual(len(parsed.deliverables), 1)
        self.assertEqual(parsed.deliverables[0].status, "Confirmed")

        # Quote validation still rejects fabricated quotes.
        bad_analysis = json.dumps(
            {
                "findings": [
                    {
                        "requirement": "Portfolio website",
                        "classification": "Confirmed",
                        "supporting_quote": "fabricated quote",
                        "explanation": "Bad quote.",
                    }
                ]
            }
        )
        with self.assertRaises(analysis.AnalysisValidationError):
            analysis.validate_analysis_response(bad_analysis, self.CASE_A_REQUEST)

        # FastAPI /api/deliverables endpoint contract preserved.
        ai_rate_limiter.reset()
        self.addCleanup(ai_rate_limiter.reset)
        client = TestClient(main.app)
        with patch.object(
            deliverables,
            "generate_structured_json",
            return_value=(raw_payload, "gemini-2.5-flash"),
        ):
            resp = client.post(
                "/api/deliverables",
                json={
                    "project_request": self.CASE_A_REQUEST,
                    "findings": [f.model_dump() for f in self.CASE_A_FINDINGS],
                },
            )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["project_request"], self.CASE_A_REQUEST)
        self.assertEqual(len(body["deliverables"]), 1)
        self.assertEqual(body["deliverables"][0]["status"], "Confirmed")
        self.assertFalse(body["deliverables"][0]["requires_confirmation"])
        self.assertEqual(
            body["uncovered_confirmed_requirements"],
            ["About section", "Project gallery", "Contact form"],
        )

    def test_broad_keywords_login_domain_checkout_do_not_authorize_unrelated_layers(self):
        request = (
            "Build a site with user login, custom domain, and Stripe checkout."
        )
        findings = [
            _make_finding("User login", "Confirmed", "user login"),
            _make_finding("Custom domain", "Confirmed", "custom domain"),
            _make_finding("Stripe checkout", "Confirmed", "Stripe checkout"),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "User Login Flow",
                        "description": "Implement the user login flow.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "User login (Confirmed)",
                    },
                    {
                        "title": "Backend Server & REST API",
                        "description": "Build the backend server and REST API endpoints.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "User login (Confirmed)",
                    },
                    {
                        "title": "Custom Domain Setup",
                        "description": "Configure the custom domain and DNS configuration.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Custom domain (Confirmed)",
                    },
                    {
                        "title": "Cloud Hosting & Deployment",
                        "description": "Set up cloud hosting and deploy the application.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Custom domain (Confirmed)",
                    },
                    {
                        "title": "Stripe Checkout",
                        "description": "Configure Stripe checkout.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Stripe checkout (Confirmed)",
                    },
                    {
                        "title": "Third-Party Webhook Integrations",
                        "description": "Implement external webhooks for checkout events.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Stripe checkout (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        by_title = {item.title: item for item in result.deliverables}

        for confirmed_title in ("User Login Flow", "Custom Domain Setup", "Stripe Checkout"):
            self.assertEqual(by_title[confirmed_title].status, "Confirmed", confirmed_title)
            self.assertFalse(by_title[confirmed_title].requires_confirmation, confirmed_title)

        for downgraded_title in (
            "Backend Server & REST API",
            "Cloud Hosting & Deployment",
            "Third-Party Webhook Integrations",
        ):
            self.assertEqual(
                by_title[downgraded_title].status,
                "Requires Confirmation",
                downgraded_title,
            )
            self.assertTrue(by_title[downgraded_title].requires_confirmation, downgraded_title)

    def test_confirmed_coverage_allows_many_to_one_reports_non_security_and_rejects_omitted_security(self):
        # 1. Multiple Confirmed findings covered by one consolidated deliverable -> uncovered == [].
        consolidated_findings = [
            _make_finding("Build a website", "Confirmed", "website"),
            _make_finding("About section", "Confirmed", "About section"),
            _make_finding("Contact form", "Confirmed", "contact form"),
        ]
        consolidated_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Portfolio Website Core Build",
                        "description": "Build the website containing the About section and contact form.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed), About section (Confirmed), Contact form (Confirmed)",
                    }
                ]
            }
        )
        consolidated_res = deliverables.validate_deliverables_response(
            consolidated_payload,
            "Build a website with an About section and contact form.",
            findings=consolidated_findings,
        )
        self.assertEqual(consolidated_res.uncovered_confirmed_requirements, [])
        self.assertEqual(len(consolidated_res.deliverables), 1)

        # 2. Omitting non-security finding reports it without inventing fake deliverables.
        partial_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Portfolio Website Core Build",
                        "description": "Build the website.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    }
                ]
            }
        )
        partial_res = deliverables.validate_deliverables_response(
            partial_payload,
            "Build a website with an About section and contact form.",
            findings=consolidated_findings,
        )
        self.assertEqual(len(partial_res.deliverables), 1)
        self.assertEqual(
            partial_res.uncovered_confirmed_requirements,
            ["About section", "Contact form"],
        )

        # 3. Focused security coverage: explicit RBAC, permissions, MFA, encryption, audit logging.
        sec_request = (
            "Build a portal with RBAC, user permissions, MFA (2FA), "
            "encryption at rest, and audit logging."
        )
        sec_findings = [
            _make_finding("Role-based access control (RBAC)", "Confirmed", "RBAC"),
            _make_finding("User permissions", "Confirmed", "user permissions"),
            _make_finding("Multi-factor authentication (MFA)", "Confirmed", "MFA (2FA)"),
            _make_finding("Data encryption at rest", "Confirmed", "encryption at rest"),
            _make_finding("Audit logging", "Confirmed", "audit logging"),
        ]

        # 3a. Valid consolidated + specific security deliverables stay Confirmed and fully covered.
        valid_sec_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Access Control & User Permissions",
                        "description": "Enforce RBAC and user permissions.",
                        "status": "Confirmed",
                        "requires_confirmation": True,  # Intentionally mismatched to verify sync.
                        "based_on": "Role-based access control (RBAC) (Confirmed), User permissions (Confirmed)",
                    },
                    {
                        "title": "Multi-Factor Authentication (MFA)",
                        "description": "Require 2FA / MFA during sign-in.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Multi-factor authentication (MFA) (Confirmed)",
                    },
                    {
                        "title": "Data Encryption & Audit Logging",
                        "description": "Encrypt data at rest and record audit logs for sensitive actions.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Data encryption at rest (Confirmed), Audit logging (Confirmed)",
                    },
                ]
            }
        )
        valid_sec_res = deliverables.validate_deliverables_response(
            valid_sec_payload,
            sec_request,
            findings=sec_findings,
        )
        self.assertEqual(valid_sec_res.uncovered_confirmed_requirements, [])
        for item in valid_sec_res.deliverables:
            self.assertEqual(item.status, "Confirmed", item.title)
            self.assertFalse(item.requires_confirmation, item.title)

        # 3b. Generic "authentication" / "security" wording does NOT satisfy RBAC, MFA, encryption, audit logging.
        generic_sec_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Application Security & User Authentication",
                        "description": "Implement standard user authentication and general application security.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": (
                            "Role-based access control (RBAC), User permissions, "
                            "Multi-factor authentication (MFA), Data encryption at rest, Audit logging"
                        ),
                    }
                ]
            }
        )
        with self.assertRaises(deliverables.DeliverablesValidationError) as exc_ctx:
            deliverables.validate_deliverables_response(
                generic_sec_payload,
                sec_request,
                findings=sec_findings,
            )
        msg = str(exc_ctx.exception)
        self.assertIn("Role-based access control (RBAC)", msg)
        self.assertIn("Multi-factor authentication (MFA)", msg)
        self.assertIn("Data encryption at rest", msg)
        self.assertIn("Audit logging", msg)

        # Verify FastAPI /api/deliverables maps omitted security requirement to safe HTTP 502.
        ai_rate_limiter.reset()
        self.addCleanup(ai_rate_limiter.reset)
        client = TestClient(main.app)
        with patch.object(
            deliverables,
            "generate_structured_json",
            return_value=(generic_sec_payload, "gemini-2.5-flash"),
        ):
            err_resp = client.post(
                "/api/deliverables",
                json={
                    "project_request": sec_request,
                    "findings": [f.model_dump() for f in sec_findings],
                },
            )
        self.assertEqual(err_resp.status_code, 502)

        # 3c. Unrequested RBAC/MFA/authentication still downgraded to Requires Confirmation.
        hallucinated_auth = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Role-Based Access Control (RBAC) & MFA",
                        "description": "Add RBAC permissions and multi-factor authentication.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    }
                ]
            }
        )
        hallucinated_res = deliverables.validate_deliverables_response(
            hallucinated_auth,
            self.CASE_A_REQUEST,
            findings=self.CASE_A_FINDINGS,
        )
        self.assertEqual(hallucinated_res.deliverables[0].status, "Requires Confirmation")
        self.assertTrue(hallucinated_res.deliverables[0].requires_confirmation)

    def test_context_aware_optional_feature_detection(self):
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        # Promises optional implementation via title.
                        "title": "Optional Dark Mode Toggle",
                        "description": "Add a dark mode theme switcher.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                    {
                        # Promises future-phase implementation in description.
                        "title": "CMS Blog Module",
                        "description": "Optionally add a CMS blog if needed in phase 2.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                    {
                        # Speculative based_on citation even with Confirmed requirement name.
                        "title": "Proposed Extra Section",
                        "description": "Implement extra landing section.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Optional stretch goal for Build a website",
                    },
                    {
                        # Mentions optional/future features ONLY as an exclusion -> stays Confirmed.
                        "title": "Portfolio Website Core Build",
                        "description": (
                            "Build the portfolio website with About section, project gallery, and contact form, "
                            "excluding optional blog and future phase CMS features."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": (
                            "Build a website (Confirmed), Portfolio content type (Confirmed), "
                            "About section (Confirmed), Project gallery (Confirmed), Contact form (Confirmed)"
                        ),
                    },
                    {
                        # Parenthetical out-of-scope mention -> stays Confirmed.
                        "title": "Contact Form Interface",
                        "description": (
                            "Include the requested contact form "
                            "(optional add-ons and future-phase features are excluded)."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Contact form (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=self.CASE_A_REQUEST,
            findings=self.CASE_A_FINDINGS,
        )
        by_title = {item.title: item for item in result.deliverables}

        for downgraded_title in (
            "Optional Dark Mode Toggle",
            "CMS Blog Module",
            "Proposed Extra Section",
        ):
            self.assertEqual(
                by_title[downgraded_title].status,
                "Requires Confirmation",
                downgraded_title,
            )
            self.assertTrue(by_title[downgraded_title].requires_confirmation, downgraded_title)

        for preserved_title in ("Portfolio Website Core Build", "Contact Form Interface"):
            self.assertEqual(by_title[preserved_title].status, "Confirmed", preserved_title)
            self.assertFalse(by_title[preserved_title].requires_confirmation, preserved_title)

    def test_duplicate_titles_always_retain_requires_confirmation_regardless_of_order(self):
        confirmed_first = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Client Contact Capability",
                        "description": "Allow clients to reach out.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Enable potential clients to reach out",
                    },
                    {
                        "title": "client contact capability",
                        "description": "Allow clients to reach out once contact method is confirmed.",
                        "status": "Requires Confirmation",
                        "requires_confirmation": False,  # Intentionally mismatched to test sync.
                        "based_on": "Enable potential clients to reach out, Specific contact mechanism or method",
                    },
                ]
            }
        )
        res_confirmed_first = deliverables.validate_deliverables_response(
            confirmed_first,
            self.CASE_B_REQUEST,
            findings=self.CASE_B_FINDINGS,
        )
        self.assertEqual(len(res_confirmed_first.deliverables), 1)
        self.assertEqual(res_confirmed_first.deliverables[0].status, "Requires Confirmation")
        self.assertTrue(res_confirmed_first.deliverables[0].requires_confirmation)

        unresolved_first = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Client Contact Capability",
                        "description": "Allow clients to reach out once contact method is confirmed.",
                        "status": "Requires Confirmation",
                        "requires_confirmation": True,
                        "based_on": "Enable potential clients to reach out, Specific contact mechanism or method",
                    },
                    {
                        "title": "Client Contact Capability",
                        "description": "Allow clients to reach out.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Enable potential clients to reach out",
                    },
                ]
            }
        )
        res_unresolved_first = deliverables.validate_deliverables_response(
            unresolved_first,
            self.CASE_B_REQUEST,
            findings=self.CASE_B_FINDINGS,
        )
        self.assertEqual(len(res_unresolved_first.deliverables), 1)
        self.assertEqual(res_unresolved_first.deliverables[0].status, "Requires Confirmation")
        self.assertTrue(res_unresolved_first.deliverables[0].requires_confirmation)

    def test_two_arg_mode_does_not_authorize_unclear_terms_in_original_request(self):
        request = "Build a single-page portfolio website with maybe a modern design."
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Portfolio Core",
                        "description": "Build the portfolio website.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                    {
                        "title": "Single-Page Design",
                        "description": "Implement single-page layout and modern design.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                ]
            }
        )
        result = deliverables.validate_deliverables_response(raw_payload, request)
        by_title = {item.title: item for item in result.deliverables}
        self.assertEqual(by_title["Portfolio Core"].status, "Confirmed")
        self.assertFalse(by_title["Portfolio Core"].requires_confirmation)
        self.assertEqual(by_title["Single-Page Design"].status, "Requires Confirmation")
        self.assertTrue(by_title["Single-Page Design"].requires_confirmation)

    def test_gdpr_xss_csrf_and_privacy_require_specific_coverage_not_generic_security(self):
        request = (
            "Build a customer portal with GDPR compliance, XSS protection, "
            "CSRF protection, and data privacy controls."
        )
        findings = [
            _make_finding("GDPR compliance", "Confirmed", "GDPR"),
            _make_finding("XSS protection", "Confirmed", "XSS"),
            _make_finding("CSRF protection", "Confirmed", "CSRF"),
            _make_finding("Data privacy controls", "Confirmed", "data privacy"),
        ]

        generic_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Application Security",
                        "description": "Implement general application security practices.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": (
                            "GDPR compliance, XSS protection, CSRF protection, Data privacy controls"
                        ),
                    }
                ]
            }
        )
        with self.assertRaises(deliverables.DeliverablesValidationError) as exc_ctx:
            deliverables.validate_deliverables_response(
                generic_payload,
                request,
                findings=findings,
            )
        msg = str(exc_ctx.exception)
        for missing_req in (
            "GDPR compliance",
            "XSS protection",
            "CSRF protection",
            "Data privacy controls",
        ):
            self.assertIn(missing_req, msg)

        specific_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Privacy & Regulatory Compliance",
                        "description": "Implement GDPR compliance and data privacy controls.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "GDPR compliance (Confirmed), Data privacy controls (Confirmed)",
                    },
                    {
                        "title": "Web Security Hardening",
                        "description": "Implement XSS protection and CSRF protection.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "XSS protection (Confirmed), CSRF protection (Confirmed)",
                    },
                ]
            }
        )
        res = deliverables.validate_deliverables_response(
            specific_payload,
            request,
            findings=findings,
        )
        self.assertEqual(res.uncovered_confirmed_requirements, [])
        for item in res.deliverables:
            self.assertEqual(item.status, "Confirmed")
            self.assertFalse(item.requires_confirmation)

    def test_single_bundled_security_finding_can_be_covered_across_multiple_deliverables(self):
        request = "Build a portal with RBAC and MFA."
        findings = [
            _make_finding("Role-based access control (RBAC) and MFA", "Confirmed", "RBAC and MFA"),
        ]

        split_covered_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "RBAC Access Control",
                        "description": "Implement RBAC permissions.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Role-based access control (RBAC) and MFA (Confirmed)",
                    },
                    {
                        "title": "Multi-Factor Authentication (MFA)",
                        "description": "Require 2FA / MFA during sign-in.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Role-based access control (RBAC) and MFA (Confirmed)",
                    },
                ]
            }
        )
        covered_res = deliverables.validate_deliverables_response(
            split_covered_payload,
            request,
            findings=findings,
        )
        self.assertEqual(covered_res.uncovered_confirmed_requirements, [])

        # Missing one of the bundled topics (MFA) must still be rejected.
        partial_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "RBAC Access Control",
                        "description": "Implement RBAC permissions.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Role-based access control (RBAC) and MFA (Confirmed)",
                    },
                    {
                        "title": "User Authentication",
                        "description": "Standard password login and security.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Role-based access control (RBAC) and MFA (Confirmed)",
                    },
                ]
            }
        )
        with self.assertRaises(deliverables.DeliverablesValidationError) as exc_ctx:
            deliverables.validate_deliverables_response(
                partial_payload,
                request,
                findings=findings,
            )
        self.assertIn("Role-based access control (RBAC) and MFA", str(exc_ctx.exception))

    def test_optional_promise_with_mixed_exclusion_downgraded_while_deferral_preserved(self):
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        # Mixed sentence promising "optionally add a blog" despite trailing exclusion.
                        "title": "Contact Form & Blog",
                        "description": (
                            "Implement the contact form, optionally add a blog, "
                            "and leave CMS out of scope."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Contact form (Confirmed)",
                    },
                    {
                        # Explicit deferral to a future phase -> core deliverable stays Confirmed.
                        "title": "Portfolio Website Core Build",
                        "description": (
                            "Build the portfolio website; optional blog features are "
                            "deferred to a future phase."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed), Portfolio content type (Confirmed)",
                    },
                    {
                        # Parenthetical postponement to phase 2 -> stays Confirmed.
                        "title": "About Section",
                        "description": (
                            "Implement the requested About section "
                            "(optional CMS postponed to phase 2)."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "About section (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=self.CASE_A_REQUEST,
            findings=self.CASE_A_FINDINGS,
        )
        by_title = {item.title: item for item in result.deliverables}

        self.assertEqual(by_title["Contact Form & Blog"].status, "Requires Confirmation")
        self.assertTrue(by_title["Contact Form & Blog"].requires_confirmation)

        for kept_confirmed in ("Portfolio Website Core Build", "About Section"):
            self.assertEqual(by_title[kept_confirmed].status, "Confirmed", kept_confirmed)
            self.assertFalse(by_title[kept_confirmed].requires_confirmation, kept_confirmed)

    def test_confirmed_stack_and_platforms_stay_confirmed_while_missing_hosting_separated(self):
        request = (
            "Build a web application with React, FastAPI, PostgreSQL, Heroku, and Cloudflare."
        )
        findings = [
            _make_finding("React frontend", "Confirmed", "React"),
            _make_finding("FastAPI backend", "Confirmed", "FastAPI"),
            _make_finding("PostgreSQL database", "Confirmed", "PostgreSQL"),
            _make_finding("Heroku platform", "Confirmed", "Heroku"),
            _make_finding("Cloudflare platform", "Confirmed", "Cloudflare"),
            _make_finding("Frontend hosting details", "Missing", None),
            _make_finding("Database hosting details", "Missing", None),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "React Frontend Application",
                        "description": "Build the web application user interface using React.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "React frontend (Confirmed)",
                    },
                    {
                        "title": "FastAPI Backend API",
                        "description": "Implement the backend server and API with FastAPI.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "FastAPI backend (Confirmed)",
                    },
                    {
                        "title": "PostgreSQL Database Setup",
                        "description": "Configure the PostgreSQL database.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "PostgreSQL database (Confirmed)",
                    },
                    {
                        "title": "Heroku Hosting Setup",
                        "description": "Configure Heroku platform hosting.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Heroku platform (Confirmed)",
                    },
                    {
                        "title": "Cloudflare Hosting Setup",
                        "description": "Configure Cloudflare hosting.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Cloudflare platform (Confirmed)",
                    },
                    {
                        "title": "Frontend Hosting Assignment on Cloudflare",
                        "description": "Configure hosting on Cloudflare for the React frontend.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "React frontend (Confirmed), Cloudflare platform (Confirmed)",
                    },
                    {
                        "title": "Database Hosting Assignment on Heroku",
                        "description": "Host PostgreSQL database on Heroku.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "PostgreSQL database (Confirmed), Heroku platform (Confirmed)",
                    },
                    {
                        "title": "FastAPI Backend Deployment on Heroku",
                        "description": "Deploy FastAPI backend to Heroku.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "FastAPI backend (Confirmed), Heroku platform (Confirmed)",
                    },
                    {
                        "title": "Frontend Hosting Configuration",
                        "description": "Select and configure the frontend hosting target.",
                        "status": "Requires Confirmation",
                        "requires_confirmation": True,
                        "based_on": "Frontend hosting details (Missing)",
                    },
                    {
                        "title": "Database Hosting Configuration",
                        "description": "Select and configure the database hosting target.",
                        "status": "Requires Confirmation",
                        "requires_confirmation": True,
                        "based_on": "Database hosting details (Missing)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        by_title = {item.title: item for item in result.deliverables}

        for confirmed_title in (
            "React Frontend Application",
            "FastAPI Backend API",
            "PostgreSQL Database Setup",
            "Heroku Hosting Setup",
            "Cloudflare Hosting Setup",
        ):
            self.assertEqual(by_title[confirmed_title].status, "Confirmed", confirmed_title)
            self.assertFalse(by_title[confirmed_title].requires_confirmation, confirmed_title)

        for downgraded_or_pending in (
            "Frontend Hosting Assignment on Cloudflare",
            "Database Hosting Assignment on Heroku",
            "FastAPI Backend Deployment on Heroku",
            "Frontend Hosting Configuration",
            "Database Hosting Configuration",
        ):
            self.assertEqual(
                by_title[downgraded_or_pending].status,
                "Requires Confirmation",
                downgraded_or_pending,
            )
            self.assertTrue(
                by_title[downgraded_or_pending].requires_confirmation,
                downgraded_or_pending,
            )

        self.assertEqual(result.uncovered_confirmed_requirements, [])
        self.assertIn(
            "frontend hosting and database hosting",
            deliverables.DELIVERABLES_SYSTEM_INSTRUCTION,
        )

    def test_order_confirmation_separated_from_unresolved_delivery_channel(self):
        request = "Build a store checkout with order confirmation."
        findings = [
            _make_finding("Store checkout", "Confirmed", "store checkout"),
            _make_finding("Order confirmation", "Confirmed", "order confirmation"),
            _make_finding("Order confirmation delivery channel", "Missing", None),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Store Checkout",
                        "description": "Implement the store checkout flow.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Store checkout (Confirmed)",
                    },
                    {
                        "title": "Order Confirmation",
                        "description": "Provide order confirmation when an order is completed.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Order confirmation (Confirmed)",
                    },
                    {
                        "title": "Order Confirmation Delivery Channel",
                        "description": "Confirm and implement the order confirmation delivery channel.",
                        "status": "Requires Confirmation",
                        "requires_confirmation": True,
                        "based_on": (
                            "Order confirmation (Confirmed), "
                            "Order confirmation delivery channel (Missing)"
                        ),
                    },
                    {
                        "title": "Order Confirmation via Email",
                        "description": "Send order confirmation by email.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Order confirmation (Confirmed)",
                    },
                    {
                        "title": "Order Confirmation via SMS",
                        "description": "Send order confirmation via SMS text message.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Order confirmation (Confirmed)",
                    },
                    {
                        "title": "Order Confirmation Push Notification",
                        "description": "Send push notifications for order confirmation.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Order confirmation (Confirmed)",
                    },
                ]
            }
        )

        result = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        by_title = {item.title: item for item in result.deliverables}

        for confirmed_title in ("Store Checkout", "Order Confirmation"):
            self.assertEqual(by_title[confirmed_title].status, "Confirmed", confirmed_title)
            self.assertFalse(by_title[confirmed_title].requires_confirmation, confirmed_title)

        for unresolved_title in (
            "Order Confirmation Delivery Channel",
            "Order Confirmation via Email",
            "Order Confirmation via SMS",
            "Order Confirmation Push Notification",
        ):
            self.assertEqual(
                by_title[unresolved_title].status,
                "Requires Confirmation",
                unresolved_title,
            )
            self.assertTrue(
                by_title[unresolved_title].requires_confirmation,
                unresolved_title,
            )

        self.assertEqual(result.uncovered_confirmed_requirements, [])
        self.assertIn("Order confirmation", deliverables.DELIVERABLES_SYSTEM_INSTRUCTION)

    def test_unrequested_design_artifacts_require_explicit_confirmation(self):
        generic_design_request = "Build a website with UI design."
        generic_design_findings = [
            _make_finding("Build a website", "Confirmed", "website"),
            _make_finding("UI design", "Confirmed", "UI design"),
        ]
        generic_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "UI Design",
                        "description": "Create the requested UI design.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "UI design (Confirmed)",
                    },
                    {
                        "title": "UI Design Wireframes",
                        "description": "Create low-fidelity wireframes for the UI design.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "UI design (Confirmed)",
                    },
                    {
                        "title": "Visual Mockups",
                        "description": "Produce high-fidelity mockups for key screens.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "UI design (Confirmed)",
                    },
                    {
                        "title": "Clickable Prototypes & Figma",
                        "description": "Build interactive prototypes in Figma.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "UI design (Confirmed)",
                    },
                    {
                        "title": "Style Guide & User Flows",
                        "description": "Author a style guide and user flows.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "UI design (Confirmed)",
                    },
                ]
            }
        )

        generic_res = deliverables.validate_deliverables_response(
            raw_text=generic_payload,
            original_request=generic_design_request,
            findings=generic_design_findings,
        )
        by_title = {item.title: item for item in generic_res.deliverables}
        self.assertEqual(by_title["UI Design"].status, "Confirmed")
        self.assertFalse(by_title["UI Design"].requires_confirmation)

        for artifact_title in (
            "UI Design Wireframes",
            "Visual Mockups",
            "Clickable Prototypes & Figma",
            "Style Guide & User Flows",
        ):
            self.assertEqual(
                by_title[artifact_title].status,
                "Requires Confirmation",
                artifact_title,
            )
            self.assertTrue(by_title[artifact_title].requires_confirmation, artifact_title)

        # Explicit wireframes confirmation authorizes ONLY wireframes, not mockups or Figma.
        explicit_wireframes_req = "Build UI design with wireframes."
        explicit_wireframes_findings = [
            _make_finding("UI design", "Confirmed", "UI design"),
            _make_finding("Wireframes", "Confirmed", "wireframes"),
        ]
        wireframes_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Wireframes",
                        "description": "Deliver wireframes for the UI design.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Wireframes (Confirmed), UI design (Confirmed)",
                    },
                    {
                        "title": "Mockups",
                        "description": "Deliver mockups for the UI design.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Wireframes (Confirmed), UI design (Confirmed)",
                    },
                    {
                        "title": "Figma Prototypes",
                        "description": "Deliver prototypes in Figma.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "UI design (Confirmed)",
                    },
                ]
            }
        )
        explicit_res = deliverables.validate_deliverables_response(
            raw_text=wireframes_payload,
            original_request=explicit_wireframes_req,
            findings=explicit_wireframes_findings,
        )
        explicit_by_title = {item.title: item for item in explicit_res.deliverables}
        self.assertEqual(explicit_by_title["Wireframes"].status, "Confirmed")
        self.assertFalse(explicit_by_title["Wireframes"].requires_confirmation)
        for unrequested in ("Mockups", "Figma Prototypes"):
            self.assertEqual(
                explicit_by_title[unrequested].status,
                "Requires Confirmation",
                unrequested,
            )
            self.assertTrue(explicit_by_title[unrequested].requires_confirmation, unrequested)

    def test_duplicate_word_cleanup_preserves_original_request_quotes_and_based_on(self):
        request = "Build a check check portal with step step onboarding and alerts."
        findings = [
            _make_finding("Check check portal", "Confirmed", "check check portal"),
            _make_finding("Step step onboarding", "Confirmed", "step step onboarding"),
            _make_finding("Alert delivery", "Confirmed", "alerts"),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Alert Notification Notification",
                        "description": (
                            "Provide the alert notification notification capability for the "
                            "check check portal."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Alert delivery (Confirmed)",
                    },
                    {
                        "title": "Alert Notification",
                        "description": "Duplicate after cleanup should deduplicate cleanly.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Alert delivery (Confirmed)",
                    },
                    {
                        "title": "Check Check Portal Portal",
                        "description": "Implement the check check portal and step step onboarding.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Check check portal (Confirmed), Step step onboarding (Confirmed)",
                    },
                ]
            }
        )

        res = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        self.assertEqual(res.project_request, request)
        self.assertEqual(len(res.deliverables), 2)

        first = res.deliverables[0]
        self.assertEqual(first.title, "Alert Notification")
        self.assertEqual(
            first.description,
            "Provide the alert notification capability for the check check portal.",
        )
        self.assertEqual(first.based_on, "Alert delivery (Confirmed)")

        second = res.deliverables[1]
        self.assertEqual(second.title, "Check Check Portal")
        self.assertEqual(
            second.description,
            "Implement the check check portal and step step onboarding.",
        )
        self.assertEqual(
            second.based_on,
            "Check check portal (Confirmed), Step step onboarding (Confirmed)",
        )

    def test_confirmed_finding_only_in_requires_confirmation_not_marked_covered_and_never_synthesized(self):
        request = "Build an order portal with order confirmation."
        findings = [
            _make_finding("Order portal", "Confirmed", "order portal"),
            _make_finding("Order confirmation", "Confirmed", "order confirmation"),
            _make_finding("Order confirmation delivery channel", "Missing", None),
        ]
        # Gemini combined Confirmed "Order confirmation" with unconfirmed email channel
        # and emitted no standalone Confirmed "Order Confirmation" deliverable.
        combined_only_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Order Portal Core",
                        "description": "Build the order portal.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Order portal (Confirmed)",
                    },
                    {
                        "title": "Order Confirmation via Email",
                        "description": "Send order confirmation by email.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Order confirmation (Confirmed)",
                    },
                ]
            }
        )

        res = deliverables.validate_deliverables_response(
            raw_text=combined_only_payload,
            original_request=request,
            findings=findings,
        )
        # Never synthesize a 3rd fake Confirmed deliverable.
        self.assertEqual(len(res.deliverables), 2)
        self.assertEqual(res.deliverables[1].status, "Requires Confirmation")
        self.assertTrue(res.deliverables[1].requires_confirmation)
        # Confirmed capability must not be silently marked covered.
        self.assertEqual(res.uncovered_confirmed_requirements, ["Order confirmation"])
        self.assertEqual(res.downgraded_confirmed_requirements, ["Order confirmation"])

        # Confirmed security requirement covered ONLY by a Requires Confirmation deliverable is rejected.
        sec_request = "Build an admin portal with RBAC."
        sec_findings = [
            _make_finding("Admin portal", "Confirmed", "admin portal"),
            _make_finding("Role-based access control (RBAC)", "Confirmed", "RBAC"),
        ]
        downgraded_sec_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Admin Portal Core",
                        "description": "Build the admin portal.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Admin portal (Confirmed)",
                    },
                    {
                        "title": "RBAC & Backend Hosting",
                        "description": "Configure RBAC permissions with cloud hosting.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Role-based access control (RBAC) (Confirmed)",
                    },
                ]
            }
        )
        with self.assertRaises(deliverables.DeliverablesValidationError) as exc_ctx:
            deliverables.validate_deliverables_response(
                raw_text=downgraded_sec_payload,
                original_request=sec_request,
                findings=sec_findings,
            )
        self.assertIn("Role-based access control (RBAC)", str(exc_ctx.exception))

    def test_duplicate_word_cleanup_preserves_legitimate_had_had_and_that_that(self):
        request = "Build a client portal with order alerts and check-in support."
        findings = [
            _make_finding("Client portal", "Confirmed", "client portal"),
            _make_finding("Order alerts", "Confirmed", "order alerts"),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Order Alerts Notification Notification",
                        "description": (
                            "Ensure that that client receives notification notification updates "
                            "and confirm if the account had had prior confirmation confirmation "
                            "before check check-in."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Order alerts (Confirmed) — notification notification",
                    },
                    {
                        "title": "Client Portal",
                        "description": (
                            "Build the client portal and verify that that's configured cleanly."
                        ),
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Client portal (Confirmed)",
                    },
                ]
            }
        )

        res = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        self.assertEqual(res.project_request, request)
        first = res.deliverables[0]
        self.assertEqual(first.title, "Order Alerts Notification")
        self.assertEqual(
            first.description,
            "Ensure that that client receives notification updates "
            "and confirm if the account had had prior confirmation "
            "before check check-in.",
        )
        # Exact based_on reference is preserved verbatim.
        self.assertEqual(first.based_on, "Order alerts (Confirmed) — notification notification")

        second = res.deliverables[1]
        self.assertEqual(
            second.description,
            "Build the client portal and verify that that's configured cleanly.",
        )


class DeliverablesExplicitExclusionTests(unittest.TestCase):
    """Defense-in-depth tests preventing explicit scope exclusions from becoming Confirmed deliverables."""

    def test_exclusion_findings_excluded_from_confirmed_refs_scope_text_and_safe_quotes(self):
        request = (
            "Build a responsive website. Explicitly out of scope: do not build a mobile app. "
            "No native iOS app is excluded from scope."
        )
        # Deliberately pass Confirmed on exclusion findings (bypassing analysis.py) to test defense-in-depth.
        website_finding = _make_finding(
            "Build a responsive website",
            "Confirmed",
            "Build a responsive website",
            explanation="Client explicitly requests a responsive website (excluding a mobile app).",
        )
        excl_by_quote = _make_finding(
            "Mobile application",
            "Confirmed",
            "do not build a mobile app",
            explanation="Extracted statement.",
        )
        excl_by_explanation = _make_finding(
            "iOS client",
            "Confirmed",
            "native iOS app",
            explanation="Native iOS app is explicitly out of scope.",
        )
        excl_by_req = _make_finding(
            "Scope exclusion: Android portal",
            "Unclear",
            "out of scope",
            explanation="Marked Unclear because it states an explicit scope exclusion.",
        )

        findings = [website_finding, excl_by_quote, excl_by_explanation, excl_by_req]
        confirmed_reqs, safe_quotes, confirmed_findings, _, exclusion_findings = (
            deliverables._extract_confirmed_references(findings)
        )
        scope_text = deliverables._build_confirmed_scope_text(request, findings)

        self.assertEqual(confirmed_reqs, ["Build a responsive website"])
        self.assertEqual(confirmed_findings, [website_finding])
        self.assertEqual(safe_quotes, ["build a responsive website"])
        self.assertEqual(len(exclusion_findings), 3)
        self.assertIn("build a responsive website", scope_text)
        self.assertNotIn("mobile app", scope_text)
        self.assertNotIn("native ios app", scope_text)

    def test_excluded_mobile_app_never_becomes_confirmed_while_website_stays_confirmed(self):
        request = "Build a website. Explicitly out of scope: do not build a mobile app."
        findings = [
            _make_finding(
                "Build a website",
                "Confirmed",
                "Build a website",
                explanation="Client explicitly wants a website (excluding mobile app).",
            ),
            _make_finding(
                "Do not build a mobile app",
                "Confirmed",
                "do not build a mobile app",
                explanation="Marked Unclear because it states an explicit scope exclusion.",
            ),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Website Core Build",
                        "description": "Build the requested website (excluding a mobile app).",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                    {
                        "title": "Mobile App Build",
                        "description": "Build a mobile app for iOS and Android.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Do not build a mobile app (Confirmed)",
                    },
                    {
                        "title": "Companion Mobile App",
                        "description": "Deliver a companion mobile app alongside the site.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed)",
                    },
                    {
                        "title": "Website With Mixed Exclusion Basis",
                        "description": "Build the core website.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a website (Confirmed), Do not build a mobile app",
                    },
                ]
            }
        )

        res = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        by_title = {item.title: item for item in res.deliverables}

        # Positive website deliverable stays Confirmed even when noting the exclusion parenthetically.
        self.assertEqual(by_title["Website Core Build"].status, "Confirmed")
        self.assertFalse(by_title["Website Core Build"].requires_confirmation)

        # Excluded mobile app and mixed-basis deliverables are never Confirmed.
        for rejected_title in (
            "Mobile App Build",
            "Companion Mobile App",
            "Website With Mixed Exclusion Basis",
        ):
            self.assertEqual(
                by_title[rejected_title].status,
                "Requires Confirmation",
                rejected_title,
            )
            self.assertTrue(by_title[rejected_title].requires_confirmation, rejected_title)

        # Excluded finding is not reported as an uncovered confirmed requirement.
        self.assertEqual(res.uncovered_confirmed_requirements, [])
        self.assertEqual(res.downgraded_confirmed_requirements, [])

    def test_excluded_findings_not_reported_as_uncovered_when_omitted_from_deliverables(self):
        request = (
            "Build a marketing website. "
            "Out of scope: do not build a mobile app or SSO login."
        )
        findings = [
            _make_finding("Build a marketing website", "Confirmed", "Build a marketing website"),
            _make_finding(
                "Do not build a mobile app",
                "Confirmed",
                "do not build a mobile app",
                explanation="Explicit scope exclusion.",
            ),
            _make_finding(
                "SSO login excluded",
                "Confirmed",
                "do not build a mobile app or SSO login",
                explanation="SSO login is explicitly out of scope.",
            ),
        ]
        # Ideal Gemini output emits ONLY the positive website deliverable.
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Marketing Website Build",
                        "description": "Build the marketing website.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a marketing website (Confirmed)",
                    }
                ]
            }
        )

        res = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        self.assertEqual(len(res.deliverables), 1)
        self.assertEqual(res.deliverables[0].status, "Confirmed")
        self.assertEqual(res.uncovered_confirmed_requirements, [])
        self.assertEqual(res.downgraded_confirmed_requirements, [])

    def test_generate_deliverables_and_api_endpoint_enforce_exclusions_and_exact_quotes(self):
        request = "Build a mobile-friendly website. Mobile app is explicitly out of scope."
        confirmed_site = _make_finding(
            "Build a mobile-friendly website",
            "Confirmed",
            "Build a mobile-friendly website",
        )
        excluded_app = _make_finding(
            "Mobile app is explicitly out of scope",
            "Unclear",
            "Mobile app is explicitly out of scope",
            explanation="Marked Unclear because it states an explicit scope exclusion.",
        )
        unverified_extra = analysis.RequirementFinding(
            requirement="Booking calendar",
            classification="Unclear",
            supporting_quote=None,
            explanation="Marked Unclear (unverified) because exact supporting evidence could not be verified; manual verification is required.",
            evidence_status="unverified",
        )

        gemini_json = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Mobile-Friendly Website",
                        "description": "Build the mobile-friendly website.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a mobile-friendly website (Confirmed)",
                    },
                    {
                        "title": "Mobile App",
                        "description": "Build a native mobile app.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Build a mobile-friendly website (Confirmed)",
                    },
                ]
            }
        )

        ai_rate_limiter.reset()
        client = TestClient(main.app)
        with patch.object(
            deliverables,
            "generate_structured_json",
            return_value=(gemini_json, "gemini-2.5-flash"),
        ) as mock_gen:
            response = client.post(
                "/api/deliverables",
                json={
                    "project_request": request,
                    "findings": [
                        confirmed_site.model_dump(),
                        excluded_app.model_dump(),
                        unverified_extra.model_dump(),
                    ],
                },
            )
        self.assertEqual(response.status_code, 200)
        prompt_sent = mock_gen.call_args.kwargs["prompt"]
        self.assertIn("Build a mobile-friendly website", prompt_sent)
        self.assertNotIn("Marked Unclear because it states an explicit scope exclusion", prompt_sent)
        self.assertNotIn("Booking calendar", prompt_sent)

        data = response.json()
        by_title = {item["title"]: item for item in data["deliverables"]}
        self.assertEqual(by_title["Mobile-Friendly Website"]["status"], "Confirmed")
        self.assertFalse(by_title["Mobile-Friendly Website"]["requires_confirmation"])
        self.assertEqual(by_title["Mobile App"]["status"], "Requires Confirmation")
        self.assertTrue(by_title["Mobile App"]["requires_confirmation"])
        self.assertEqual(data["uncovered_confirmed_requirements"], [])

        # Exclusion-only requests yield zero deliverables without calling Gemini.
        with patch.object(deliverables, "generate_structured_json") as mock_skip:
            excl_only = deliverables.generate_deliverables(
                deliverables.DeliverablesRequest(
                    project_request="Do not build a mobile app.",
                    findings=[
                        _make_finding(
                            "Do not build a mobile app",
                            "Unclear",
                            "Do not build a mobile app",
                            explanation="Explicit scope exclusion.",
                        )
                    ],
                )
            )
        self.assertEqual(mock_skip.call_count, 0)
        self.assertEqual(excl_only.deliverables, [])

        # Exact-quote validation remains enforced on /api/deliverables.
        ai_rate_limiter.reset()
        bad_quote_res = client.post(
            "/api/deliverables",
            json={
                "project_request": request,
                "findings": [
                    {
                        "requirement": "Mobile app",
                        "classification": "Unclear",
                        "supporting_quote": "fabricated quote not in request",
                        "explanation": "Out of scope.",
                        "evidence_status": "verified",
                    }
                ],
            },
        )
        self.assertEqual(bad_quote_res.status_code, 422)

    def test_ordinary_positive_exclusion_filter_requirement_remains_confirmed(self):
        request = "Build an order portal that lets admins export orders excluding canceled records."
        findings = [
            _make_finding("Order portal", "Confirmed", "order portal"),
            _make_finding(
                "Export orders excluding canceled records",
                "Confirmed",
                "export orders excluding canceled records",
                explanation="Admins should export orders with canceled records excluded from CSV exports.",
            ),
        ]
        raw_payload = json.dumps(
            {
                "deliverables": [
                    {
                        "title": "Order Portal",
                        "description": "Build the order portal.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Order portal (Confirmed)",
                    },
                    {
                        "title": "Order Export Filter",
                        "description": "Allow admins to export orders excluding canceled records.",
                        "status": "Confirmed",
                        "requires_confirmation": False,
                        "based_on": "Export orders excluding canceled records (Confirmed)",
                    },
                ]
            }
        )

        res = deliverables.validate_deliverables_response(
            raw_text=raw_payload,
            original_request=request,
            findings=findings,
        )
        self.assertEqual([d.status for d in res.deliverables], ["Confirmed", "Confirmed"])
        self.assertEqual(res.uncovered_confirmed_requirements, [])


if __name__ == "__main__":
    unittest.main()
