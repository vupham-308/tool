"""Run through ApiIntegrationTest with KAI_BROWSER_BASE pointing to local Vite."""
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def check(browser, width, fixture, frontend, api):
    page = browser.new_page(viewport={"width": width, "height": 850})
    calls = []
    responses = []
    fail_next = False

    def grade(route):
        nonlocal fail_next
        path = urlsplit(route.request.url).path.split("/api/", 1)[1]
        calls.append((path, route.request.post_data_json["picks"]))
        if fail_next:
            fail_next = False
            return route.fulfill(status=503, json={"message": "Kai Nihongo chưa sẵn sàng để chấm trợ từ."})
        response = route.fetch(url=f"{api}/api/{path}")
        assert response.ok, response.text()
        responses.append(response.json())
        route.fulfill(response=response)

    page.route("**/data/bunkei/index.json", lambda route: route.fulfill(json=[{"id": "30", "title": "Bài 30"}]))
    page.route("**/data/bunkei/30/lesson.json", lambda route: route.fulfill(json=fixture))
    page.route("**/api/grade/bunkei/**", grade)
    page.goto(f"{frontend.rstrip('/')}/japanese/#work-30-1")

    row_button = page.get_by_role("button", name="Kiểm tra câu 1", exact=True)
    needs_context = page.get_by_text("Ô 1 Cần thêm ngữ cảnh", exact=True)
    expect(row_button).to_be_disabled()
    page.get_by_label("Câu 1 ô 1", exact=True).fill("は")
    page.get_by_label("Câu 1 ô 2", exact=True).fill("へ")
    row_button.click()
    expect(needs_context).to_be_visible()
    expect(page.get_by_text("降る", exact=False).last).to_be_visible()
    assert calls == [("grade/bunkei/30/1/items/1", {"0": "は", "1": "へ"})]
    assert len(responses[0]) == 2
    expect(page.locator(".bk-item").nth(1).locator(".bk-field-mark")).to_have_count(0)
    expect(page.locator(".bk-item").nth(2).locator(".bk-field-mark")).to_have_count(0)

    page.get_by_label("Câu 2 ô 1", exact=True).fill("は")
    page.get_by_role("button", name="青", exact=True).click()
    page.get_by_role("button", name="Kiểm tra", exact=True).click()
    expect(page.get_by_text("Điểm 1/2 ô · 2 ô cần đối chiếu", exact=True)).to_be_visible()
    expect(page.get_by_text("Chưa đủ căn cứ để chấm", exact=False)).to_be_visible()
    assert calls[1] == ("grade/bunkei/30/1", {"1": {"0": "は", "1": "へ"}, "2": {"0": "は"}, "3": {"0": "青"}})
    assert responses[1]["items"][0] == responses[0]

    page.get_by_role("button", name="Làm lại bài", exact=True).click()
    expect(page.get_by_label("Câu 1 ô 1", exact=True)).to_have_value("は")
    expect(page.locator(".bk-field-mark")).to_have_count(0)
    fail_next = True
    row_button.click()
    expect(page.get_by_text("Kai Nihongo chưa sẵn sàng để chấm trợ từ.")).to_be_visible()
    row_button.click()
    expect(needs_context).to_be_visible()
    page.get_by_label("Câu 1 ô 1", exact=True).fill("が")
    expect(needs_context).to_have_count(0)
    assert [route for route, _ in calls] == [
        "grade/bunkei/30/1/items/1", "grade/bunkei/30/1", "grade/bunkei/30/1/items/1", "grade/bunkei/30/1/items/1",
    ]
    old_result = responses[1]
    old_result["all"] = 4
    old_result["items"][0][0]["right"] = False
    old_result["items"][1][0]["right"] = False
    page.evaluate("""([picks, result]) => localStorage.setItem('jp-bunkei-30', JSON.stringify({
        1: {picks, result, ok: 1, all: 4, checked: true, completed: true, at: Date.now()}
    }))""", [calls[1][1], old_result])
    page.reload()
    expect(page.get_by_text("Điểm 1/2 ô · 2 ô cần đối chiếu", exact=True)).to_be_visible()
    assert len(calls) == 4

    page.get_by_role("button", name="Làm lại bài", exact=True).click()
    nav = page.get_by_role("navigation", name="Danh sách bài tập").get_by_role("button")
    row_button.click()
    expect(needs_context).to_be_visible()
    page.get_by_role("button", name="Kiểm tra câu 3", exact=True).click()
    expect(page.locator(".bk-item").nth(2).get_by_text("Chưa đạt", exact=False)).to_be_visible()
    expect(nav).not_to_have_attribute("data-checked", "")
    page.reload()
    expect(needs_context).to_be_visible()
    expect(nav).not_to_have_attribute("data-checked", "")

    row_two = page.get_by_role("button", name="Kiểm tra câu 2", exact=True)
    fail_next = True
    row_two.click()
    expect(page.get_by_text("Kai Nihongo chưa sẵn sàng để chấm trợ từ.")).to_be_visible()
    expect(nav).not_to_have_attribute("data-checked", "")
    row_two.click()
    expect(nav).to_have_attribute("data-checked", "")
    expect(nav).to_contain_text("Đã kiểm tra")
    expect(page.get_by_text("Điểm 1/2 ô · 2 ô cần đối chiếu", exact=True)).to_be_visible()
    page.reload()
    expect(nav).to_have_attribute("data-checked", "")
    assert [route for route, _ in calls[4:]] == [
        "grade/bunkei/30/1/items/1", "grade/bunkei/30/1/items/3", "grade/bunkei/30/1/items/2", "grade/bunkei/30/1/items/2",
    ]

    page.get_by_label("Câu 1 ô 1", exact=True).fill("が")
    expect(nav).not_to_have_attribute("data-checked", "")
    expect(page.get_by_text("Chưa đủ căn cứ để chấm", exact=False)).to_be_visible()
    row_button.click()
    expect(nav).to_have_attribute("data-checked", "")
    expect(page.get_by_text("Điểm 2/3 ô · 1 ô cần đối chiếu", exact=True)).to_be_visible()
    assert calls[-1] == ("grade/bunkei/30/1/items/1", {"0": "が", "1": "へ"})
    page.close()


if __name__ == "__main__":
    fixture_path, frontend, api = sys.argv[1:]
    fixture = json.loads(Path(fixture_path).read_text(encoding="utf-8"))
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for width in (1280, 390):
            check(browser, width, fixture, frontend, api)
        print("Workbook browser checks passed at 1280 and 390 pixels.")
