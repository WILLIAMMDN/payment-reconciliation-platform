"""Worker command-surface tests."""

import pytest

from recon_worker.cli import _parser


def test_server_ocr_command_is_not_available() -> None:
    parser = _parser()

    with pytest.raises(SystemExit):
        parser.parse_args(["consume-evidence"])
