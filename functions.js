const filters = document.querySelector(".project-filters");
const filterButtons = document.querySelectorAll(".filter");
const extraFilters = document.querySelectorAll(".extra-filter");
const projects = document.querySelectorAll(".project-card");
const showMore = document.querySelector(".show-more");
const themeToggle = document.querySelector(".theme-toggle");
const siteHeader = document.querySelector(".site-header");
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
const priorityCategories = new Set(["architecture", "fpga", "vlsi"]);

let lastScrollPosition = Math.max(window.scrollY, 0);
let selectedCategory = "architecture";
let expanded = false;
let savedTheme;

window.addEventListener("scroll", () => {
  const currentPosition = Math.max(window.scrollY, 0);
  if (currentPosition <= 80) {
    siteHeader.classList.remove("is-hidden");
    lastScrollPosition = currentPosition;
    return;
  }
  if (Math.abs(currentPosition - lastScrollPosition) < 8) return;

  const keyboardFocus = siteHeader.contains(document.activeElement) &&
    document.activeElement.matches(":focus-visible");
  siteHeader.classList.toggle("is-hidden", currentPosition > lastScrollPosition && !keyboardFocus);
  lastScrollPosition = currentPosition;
}, { passive: true });

siteHeader.addEventListener("focusin", () => {
  siteHeader.classList.remove("is-hidden");
  lastScrollPosition = Math.max(window.scrollY, 0);
});

try {
  savedTheme = localStorage.getItem("portfolio-theme");
} catch (error) {
  console.warn("Could not read the saved theme preference.", error);
}

function setTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.dataset.theme = theme;
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  themeToggle.querySelector("use").setAttribute("href", dark ? "#symbol-sun" : "#symbol-moon");
}

setTheme(savedTheme === "light" || savedTheme === "dark" ? savedTheme : systemTheme.matches ? "dark" : "light");
themeToggle.hidden = false;

themeToggle.addEventListener("click", () => {
  savedTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(savedTheme);
  try {
    localStorage.setItem("portfolio-theme", savedTheme);
  } catch (error) {
    console.warn("Could not save the theme preference.", error);
  }
});

systemTheme.addEventListener("change", (event) => {
  if (savedTheme !== "light" && savedTheme !== "dark") {
    setTheme(event.matches ? "dark" : "light");
  }
});

function updateProjects() {
  filterButtons.forEach((button) => {
    const selected = button.dataset.filter === selectedCategory;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });

  extraFilters.forEach((button) => {
    button.hidden = !expanded;
  });

  projects.forEach((project) => {
    const categories = project.dataset.category.split(" ");
    const inScope = expanded || priorityCategories.has(categories[0]);
    project.hidden = !inScope || (selectedCategory !== "all" && !categories.includes(selectedCategory));
  });

  showMore.setAttribute("aria-expanded", String(expanded));
  showMore.innerHTML = `${expanded ? "Show fewer projects" : "Show more projects"} <span aria-hidden="true"><svg class="symbol"><use href="#symbol-${expanded ? "up" : "down"}"></use></svg></span>`;
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    selectedCategory = button.dataset.filter;
    if (selectedCategory === "all") expanded = true;
    updateProjects();
  });
});

showMore.addEventListener("click", () => {
  expanded = !expanded;
  selectedCategory = expanded ? "all" : "architecture";
  updateProjects();
});

updateProjects();
filters.hidden = false;
showMore.hidden = false;
