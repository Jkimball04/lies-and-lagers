// Searching Wikipedia, for prompts the host makes up on the spot.

const API = "https://en.wikipedia.org/w/api.php";

async function ask(params) {
  const settings = new URLSearchParams({ action: "query", format: "json", formatversion: "2", origin: "*", ...params });
  const response = await fetch(`${API}?${settings}`);
  if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);
  return (await response.json()).query;
}

// Wikipedia sends some of its text as HTML. This keeps just the words.
const plainText = html => new DOMParser().parseFromString(html || "", "text/html").body.textContent.trim();

export async function searchPages(words) {
  const { search } = await ask({ list: "search", srsearch: words, srlimit: "8" });
  return search.map(({ title, snippet }) => ({ title, snippet: plainText(snippet) }));
}

// A page's opening paragraphs and its main picture, if it has one that's free to use.
export async function readPage(title) {
  const { pages: [page] } = await ask({
    prop: "extracts|pageimages", titles: title, redirects: "1",
    exintro: "1", explaintext: "1", piprop: "thumbnail|name", pithumbsize: "1280",
  });
  const image = page.thumbnail && {
    url: page.thumbnail.source, width: page.thumbnail.width, height: page.thumbnail.height, covers: [],
    ...await pictureCredit(page.pageimage),
  };
  return { title: page.title, extract: page.extract || "", image };
}

// Who made a picture, and its licence. It's shown at the reveal.
async function pictureCredit(file) {
  try {
    const { pages: [page] } = await ask({
      prop: "imageinfo", titles: `File:${file}`, iiprop: "extmetadata", iiextmetadatafilter: "Artist|LicenseShortName",
    });
    const { Artist, LicenseShortName } = page.imageinfo[0].extmetadata;
    return { credit: plainText(Artist?.value), license: LicenseShortName?.value || "" };
  } catch {
    return { credit: "", license: "" }; // the TV says "unknown"
  }
}
