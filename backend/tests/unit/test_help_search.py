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
