"""Unit tests for pure business branding validation and MIME sniffing rules."""

import pytest

from recon_api.modules.business_branding.domain.enums import AllowedLogoMimeType
from recon_api.modules.business_branding.domain.errors import (
    DisplayNameTooLongError,
    FooterTextTooLongError,
    InvalidHexColorError,
)
from recon_api.modules.business_branding.domain.value_objects import (
    MAX_DISPLAY_NAME_LENGTH,
    MAX_FOOTER_TEXT_LENGTH,
    normalize_display_name,
    normalize_footer_text,
    normalize_hex_color,
    sniff_logo_mime_type,
)


class TestNormalizeHexColor:
    def test_accepts_and_uppercases_valid_hex(self) -> None:
        assert normalize_hex_color("#255dff") == "#255DFF"

    def test_none_passes_through(self) -> None:
        assert normalize_hex_color(None) is None

    def test_blank_string_clears_to_none(self) -> None:
        assert normalize_hex_color("   ") is None

    @pytest.mark.parametrize(
        "value",
        [
            "255DFF",  # missing '#'
            "#25F",  # short 3-digit form
            "#255DFFAA",  # alpha channel
            "rgb(37, 93, 255)",  # CSS function
            "red",  # CSS keyword
            "#GGGGGG",  # non-hex digits
            "<script>",
        ],
    )
    def test_rejects_non_strict_hex(self, value: str) -> None:
        with pytest.raises(InvalidHexColorError):
            normalize_hex_color(value)


class TestNormalizeDisplayName:
    def test_trims_whitespace(self) -> None:
        assert normalize_display_name("  Botica Central  ") == "Botica Central"

    def test_blank_clears_to_none(self) -> None:
        assert normalize_display_name("   ") is None

    def test_none_passes_through(self) -> None:
        assert normalize_display_name(None) is None

    def test_rejects_too_long(self) -> None:
        with pytest.raises(DisplayNameTooLongError):
            normalize_display_name("x" * (MAX_DISPLAY_NAME_LENGTH + 1))

    def test_accepts_exact_max_length(self) -> None:
        value = "x" * MAX_DISPLAY_NAME_LENGTH
        assert normalize_display_name(value) == value


class TestNormalizeFooterText:
    def test_trims_whitespace(self) -> None:
        assert normalize_footer_text("  Gracias por su compra  ") == "Gracias por su compra"

    def test_blank_clears_to_none(self) -> None:
        assert normalize_footer_text("") is None

    def test_rejects_too_long(self) -> None:
        with pytest.raises(FooterTextTooLongError):
            normalize_footer_text("x" * (MAX_FOOTER_TEXT_LENGTH + 1))


class TestSniffLogoMimeType:
    def test_detects_png_signature(self) -> None:
        header = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
        assert sniff_logo_mime_type(header) is AllowedLogoMimeType.PNG

    def test_detects_jpeg_signature(self) -> None:
        header = b"\xff\xd8\xff\xe0\x00\x10JFIF"
        assert sniff_logo_mime_type(header) is AllowedLogoMimeType.JPEG

    def test_detects_webp_signature(self) -> None:
        header = b"RIFF\x24\x00\x00\x00WEBPVP8 "
        assert sniff_logo_mime_type(header) is AllowedLogoMimeType.WEBP

    def test_rejects_svg_disguised_as_png(self) -> None:
        """An XSS-carrying SVG must never be accepted regardless of declared MIME type."""
        svg_payload = b"<svg onload=alert(1) xmlns='http://www.w3.org/2000/svg'>"
        assert sniff_logo_mime_type(svg_payload) is None

    def test_rejects_executable_disguised_as_image(self) -> None:
        elf_header = b"\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00"
        assert sniff_logo_mime_type(elf_header) is None

    def test_rejects_truncated_riff_without_webp_tag(self) -> None:
        assert sniff_logo_mime_type(b"RIFF\x00\x00\x00\x00AVI ") is None

    def test_rejects_empty_bytes(self) -> None:
        assert sniff_logo_mime_type(b"") is None
