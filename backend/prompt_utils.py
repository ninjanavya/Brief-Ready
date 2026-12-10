import secrets


def delimit_untrusted_block(content: str, label: str) -> tuple[str, str]:
    """Wrap untrusted text in a per-call random boundary so embedded tags cannot break out."""
    safe_label = "".join(ch if ch.isalnum() or ch == "_" else "_" for ch in label.upper())
    boundary = f"{safe_label}_{secrets.token_hex(16)}"
    while boundary in content:
        boundary = f"{safe_label}_{secrets.token_hex(16)}"

    begin_marker = f"<<<BEGIN_{boundary}>>>"
    end_marker = f"<<<END_{boundary}>>>"
    return boundary, f"{begin_marker}\n{content}\n{end_marker}"
