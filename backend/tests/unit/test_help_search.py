"""Help understands a plain sentence (release review, Dec 29): each question
below finds the article that answers it first, and a result's line is words,
not Markdown."""

from __future__ import annotations

import pytest

from homeframe.features import help as help_articles

pytestmark = pytest.mark.skipif(
    not help_articles.articles(), reason="no docs/help in this checkout"
)

QUESTIONS = {
    "send a photo from my phone": "send-a-photo",
    "someone is at the door": "doorbell",
    "shopping list on the board": "todo-lists",
    "limit what a guest account can do": "who-can-do-what",
    "monitoring": "device-health",
    "export a board": "community-gallery",
    "why isn't my lock in the list": "tiles-for-any-device",
    "why isn\u2019t my lock in the list": "tiles-for-any-device",
    "calendar on the kitchen screen": "calendars",
    # Single words and a short query still find what they did.
    "music assistant token": "music-assistant",
    "Frigate": "frigate",
    # A screen showing nothing, in the words people use for it (#391).
    "my tablet is black": "screen-is-blank",
    "the screen is blank": "screen-is-blank",
    "dark screen": "screen-is-blank",
    "won't wake": "screen-is-blank",
    "dim a light": "lights",
}


@pytest.mark.parametrize(("question", "article"), QUESTIONS.items())
def test_a_plain_question_finds_its_article_first(question: str, article: str) -> None:
    results = help_articles.search(question)
    assert results, question
    assert results[0][0].name == article, [a.name for a, _ in results[:5]]


def test_the_words_that_say_nothing_are_dropped() -> None:
    assert help_articles.query_words("Why isn't my lock in the list?") == ["lock", "list"]
    assert help_articles.query_words("the lights") == ["light"]
    assert help_articles.search("the of and") == []


def test_a_result_line_is_plain_words() -> None:
    for question in QUESTIONS:
        for article, line in help_articles.search(question):
            for mark in ("**", "](", "`", "|"):
                assert mark not in line, (question, article.name, line)
            assert not line.startswith(("#", "- ", "> ")), (question, article.name, line)


def test_front_matter_is_read_and_never_served() -> None:
    article = help_articles.get("doorbell")
    assert article is not None
    assert article.body.startswith("# ")
    assert "someone at the door" in article.keywords
    assert help_articles.split_front_matter("# Title\n\ntext") == ({}, "# Title\n\ntext")
    assert help_articles.split_front_matter("---\nkeywords: [a, b c]\n---\n\n# T\n")[0] == {
        "keywords": ["a", "b c"]
    }


def test_plain_takes_the_markdown_out() -> None:
    said = help_articles.plain("- **Bold** and [a link](x.md) and `code`")
    assert said == "Bold and a link and code"
    assert help_articles.plain("1. Open **Screens → Add**") == "Open Screens → Add"


def test_a_preview_ends_on_a_whole_word() -> None:
    # "Music Assis" was a preview cut at its 200th letter (#391).
    long = "word " * 60
    clipped = help_articles.clip(long.strip())
    assert len(clipped) <= 200 and clipped.endswith("word…")
    assert help_articles.clip("short") == "short"
    for article in help_articles.articles().values():
        summary = article.summary()
        assert len(summary) <= 200
        if not summary.endswith("…"):
            continue
        kept = summary[:-1]
        line = next(help_articles.plain(ln) for ln in article.body.splitlines()[1:]
                    if ln.strip() and not ln.startswith("#"))
        # What is kept is the line's start, and the line goes on after a word's end.
        assert line.startswith(kept), article.name
        assert not line[len(kept)].isalnum(), (article.name, summary)
