/* ==========================================================================
   BanketLux — Vanilla JavaScript (bez eksternih biblioteka)
   Funkcionalnosti: navigacija, filter opreme, auto-popuna forme, lightbox,
   priprema upita za WhatsApp / Viber / kopiranje
   ========================================================================== */

(function () {
  "use strict";

  const PHONE_E164 = "381603808175";

  // Google Apps Script Web App URL (javni endpoint koji samo prima nove upite preko POST-a;
  // tajni API_TOKEN za čitanje upita nalazi se isključivo u BanketLux Android aplikaciji).
  const WEB_INQUIRY_ENDPOINT = "https://script.google.com/macros/s/AKfycbxDr-4exSlQ_9YMVvO6bMuNH-VNr3Tf2T1wA_gl2CXQM4QV1I0O3db-_I2WUXvGYx9M3Q/exec";

  /* ------------------------------------------------------------------------
     Pomoćne funkcije
     ------------------------------------------------------------------------ */
  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.hidden = true;
    }, 3200);
  }

  function formatSerbianDate(isoDate) {
    if (!isoDate) return "";
    const parts = isoDate.split("-");
    if (parts.length !== 3) return isoDate;
    return parts[2] + "." + parts[1] + "." + parts[0] + ".";
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.left = "-9999px";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        const ok = document.execCommand("copy");
        document.body.removeChild(textarea);
        if (ok) resolve();
        else reject(new Error("Kopiranje nije uspelo."));
      } catch (err) {
        document.body.removeChild(textarea);
        reject(err);
      }
    });
  }

  /* ------------------------------------------------------------------------
     1. Header scroll efekat i mobilni hamburger meni
     ------------------------------------------------------------------------ */
  const header = document.getElementById("siteHeader");
  const navToggle = document.getElementById("navToggle");
  const mobileMenu = document.getElementById("mobileMenu");

  function updateHeaderState() {
    if (!header) return;
    if (window.scrollY > 36) {
      header.classList.add("is-scrolled");
    } else {
      header.classList.remove("is-scrolled");
    }
  }

  function setMobileMenuOpen(isOpen) {
    if (!navToggle || !mobileMenu) return;
    navToggle.setAttribute("aria-expanded", String(isOpen));
    navToggle.setAttribute("aria-label", isOpen ? "Zatvori meni" : "Otvori meni");
    mobileMenu.hidden = !isOpen;
  }

  updateHeaderState();
  window.addEventListener("scroll", updateHeaderState, { passive: true });

  if (navToggle && mobileMenu) {
    navToggle.addEventListener("click", function () {
      const isCurrentlyOpen = navToggle.getAttribute("aria-expanded") === "true";
      setMobileMenuOpen(!isCurrentlyOpen);
    });

    mobileMenu.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        setMobileMenuOpen(false);
      });
    });

    window.addEventListener("resize", function () {
      if (window.innerWidth > 1024) {
        setMobileMenuOpen(false);
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && navToggle.getAttribute("aria-expanded") === "true") {
        setMobileMenuOpen(false);
        navToggle.focus();
      }
    });
  }

  /* Aktivni link u navigaciji pri skrolovanju */
  const navLinks = Array.from(document.querySelectorAll(".main-nav .nav-link"));
  const sections = navLinks
    .map(function (link) {
      const id = link.getAttribute("href");
      return id && id.startsWith("#") ? document.querySelector(id) : null;
    })
    .filter(Boolean);

  if ("IntersectionObserver" in window && sections.length) {
    const navObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            const targetId = "#" + entry.target.id;
            navLinks.forEach(function (link) {
              link.classList.toggle("is-active", link.getAttribute("href") === targetId);
            });
          }
        });
      },
      { rootMargin: "-35% 0px -55% 0px" }
    );
    sections.forEach(function (sec) {
      navObserver.observe(sec);
    });
  }

  /* ------------------------------------------------------------------------
     2. Filter tabovi za Opremu
     ------------------------------------------------------------------------ */
  const filterTabs = Array.from(document.querySelectorAll(".filter-tab"));
  const equipmentCards = Array.from(document.querySelectorAll(".equipment-card"));

  filterTabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      const selectedFilter = tab.getAttribute("data-filter");

      filterTabs.forEach(function (btn) {
        const active = btn === tab;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", String(active));
      });

      equipmentCards.forEach(function (card) {
        const cardCat = card.getAttribute("data-category");
        const shouldShow = selectedFilter === "sve" || cardCat === selectedFilter;
        card.classList.toggle("is-hidden", !shouldShow);
        if (shouldShow) {
          card.classList.add("is-visible");
        }
      });
    });
  });

  /* ------------------------------------------------------------------------
     3. Dugme "Zatraži ponudu" -> skrol do forme i automatsko popunjavanje
     ------------------------------------------------------------------------ */
  const equipmentInput = document.getElementById("odabranaOprema");
  const clearEquipmentBtn = document.getElementById("clearEquipmentBtn");
  const contactSection = document.getElementById("kontakt");
  const nameInput = document.getElementById("imePrezime");
  const inquiryResult = document.getElementById("inquiryResult");

  function syncClearButton() {
    if (!equipmentInput || !clearEquipmentBtn) return;
    clearEquipmentBtn.hidden = equipmentInput.value.trim().length === 0;
  }

  if (equipmentInput) {
    equipmentInput.addEventListener("input", syncClearButton);
  }

  if (clearEquipmentBtn && equipmentInput) {
    clearEquipmentBtn.addEventListener("click", function () {
      equipmentInput.value = "";
      syncClearButton();
      equipmentInput.focus();
    });
  }

  document.querySelectorAll(".js-request-quote").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const itemName = btn.getAttribute("data-equipment");
      if (!itemName || !equipmentInput) return;

      const currentItems = equipmentInput.value
        .split(",")
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean);

      if (!currentItems.includes(itemName)) {
        currentItems.push(itemName);
      }

      equipmentInput.value = currentItems.join(", ");
      syncClearButton();

      if (inquiryResult && !inquiryResult.hidden) {
        inquiryResult.hidden = true;
      }

      if (contactSection) {
        contactSection.scrollIntoView({ behavior: "smooth", block: "start" });
      }

      equipmentInput.classList.remove("is-highlighted");
      void equipmentInput.offsetWidth;
      equipmentInput.classList.add("is-highlighted");
      setTimeout(function () {
        equipmentInput.classList.remove("is-highlighted");
      }, 2200);

      showToast("Dodato u upit: " + itemName);

      if (nameInput && !nameInput.value.trim()) {
        setTimeout(function () {
          nameInput.focus({ preventScroll: true });
        }, 550);
      }
    });
  });

  /* ------------------------------------------------------------------------
     4. Galerija + Lightbox (Escape, strelice levo/desno, swipe)
     ------------------------------------------------------------------------ */
  const galleryTriggers = Array.from(document.querySelectorAll(".gallery-trigger"));
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxCaption = document.getElementById("lightboxCaption");
  const lightboxCounter = document.getElementById("lightboxCounter");
  const lightboxClose = document.getElementById("lightboxClose");
  const lightboxPrev = document.getElementById("lightboxPrev");
  const lightboxNext = document.getElementById("lightboxNext");

  let activeGalleryIndex = 0;
  let lastFocusedTrigger = null;
  let touchStartX = 0;

  function renderLightboxItem(index) {
    if (!galleryTriggers.length || !lightboxImg) return;
    const total = galleryTriggers.length;
    activeGalleryIndex = ((index % total) + total) % total;

    const trigger = galleryTriggers[activeGalleryIndex];
    const src = trigger.getAttribute("data-src") || "";
    const caption = trigger.getAttribute("data-caption") || "";
    const imgEl = trigger.querySelector("img");
    const alt = imgEl ? imgEl.getAttribute("alt") || caption : caption;

    lightboxImg.src = src;
    lightboxImg.alt = alt;
    if (lightboxCaption) lightboxCaption.textContent = caption;
    if (lightboxCounter) lightboxCounter.textContent = activeGalleryIndex + 1 + " / " + total;
  }

  function openLightbox(index, triggerEl) {
    if (!lightbox) return;
    lastFocusedTrigger = triggerEl || document.activeElement;
    renderLightboxItem(index);
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    if (lightboxClose) lightboxClose.focus();
  }

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    document.body.style.overflow = "";
    if (lastFocusedTrigger && typeof lastFocusedTrigger.focus === "function") {
      lastFocusedTrigger.focus();
    }
  }

  galleryTriggers.forEach(function (trigger, idx) {
    trigger.addEventListener("click", function () {
      openLightbox(idx, trigger);
    });
  });

  if (lightbox) {
    lightbox.addEventListener("click", function (e) {
      if (e.target && e.target.getAttribute("data-close") === "true") {
        closeLightbox();
      }
    });

    lightbox.addEventListener(
      "touchstart",
      function (e) {
        if (e.changedTouches && e.changedTouches.length) {
          touchStartX = e.changedTouches[0].clientX;
        }
      },
      { passive: true }
    );

    lightbox.addEventListener(
      "touchend",
      function (e) {
        if (!e.changedTouches || !e.changedTouches.length) return;
        const deltaX = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(deltaX) > 45) {
          if (deltaX < 0) renderLightboxItem(activeGalleryIndex + 1);
          else renderLightboxItem(activeGalleryIndex - 1);
        }
      },
      { passive: true }
    );
  }

  if (lightboxClose) lightboxClose.addEventListener("click", closeLightbox);
  if (lightboxPrev) {
    lightboxPrev.addEventListener("click", function () {
      renderLightboxItem(activeGalleryIndex - 1);
    });
  }
  if (lightboxNext) {
    lightboxNext.addEventListener("click", function () {
      renderLightboxItem(activeGalleryIndex + 1);
    });
  }

  document.addEventListener("keydown", function (e) {
    if (!lightbox || lightbox.hidden) return;
    if (e.key === "Escape") {
      closeLightbox();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      renderLightboxItem(activeGalleryIndex - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      renderLightboxItem(activeGalleryIndex + 1);
    }
  });

  /* ------------------------------------------------------------------------
     5. Forma za upit -> priprema poruke za WhatsApp / Viber / Kopiranje
     ------------------------------------------------------------------------ */
  const inquiryForm = document.getElementById("inquiryForm");
  const phoneInput = document.getElementById("telefon");
  const dateInput = document.getElementById("datumDogadjaja");
  const locationInput = document.getElementById("lokacija");
  const noteInput = document.getElementById("napomena");
  const honeypotInput = document.getElementById("website");
  const submitInquiryBtn = document.getElementById("submitInquiryBtn");
  const errIme = document.getElementById("errIme");
  const errTelefon = document.getElementById("errTelefon");
  const resultBadge = document.getElementById("resultBadge");
  const resultStatus = document.getElementById("resultStatus");
  const messagePreview = document.getElementById("messagePreview");
  const whatsappBtn = document.getElementById("whatsappBtn");
  const viberBtn = document.getElementById("viberBtn");
  const copyMsgBtn = document.getElementById("copyMsgBtn");
  const copyBtnLabel = document.getElementById("copyBtnLabel");
  const editInquiryBtn = document.getElementById("editInquiryBtn");

  // Postavi današnji datum kao minimum za izbor datuma događaja
  if (dateInput) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");
    dateInput.min = yyyy + "-" + mm + "-" + dd;
  }

  let latestPreparedMessage = "";

  function clearFieldError(inputEl, errEl) {
    if (inputEl) inputEl.classList.remove("is-invalid");
    if (errEl) errEl.textContent = "";
  }

  if (nameInput) {
    nameInput.addEventListener("input", function () {
      clearFieldError(nameInput, errIme);
    });
  }
  if (phoneInput) {
    phoneInput.addEventListener("input", function () {
      clearFieldError(phoneInput, errTelefon);
    });
  }

  if (inquiryForm) {
    inquiryForm.addEventListener("submit", function (e) {
      e.preventDefault();

      const ime = nameInput ? nameInput.value.trim() : "";
      const tel = phoneInput ? phoneInput.value.trim() : "";
      const datum = dateInput ? dateInput.value.trim() : "";
      const lokacija = locationInput ? locationInput.value.trim() : "";
      const oprema = equipmentInput ? equipmentInput.value.trim() : "";
      const napomena = noteInput ? noteInput.value.trim() : "";

      let hasError = false;
      clearFieldError(nameInput, errIme);
      clearFieldError(phoneInput, errTelefon);

      if (ime.length < 2) {
        if (nameInput) nameInput.classList.add("is-invalid");
        if (errIme) errIme.textContent = "Molimo unesite vaše ime i prezime.";
        hasError = true;
      }

      const digitsOnly = tel.replace(/\D/g, "");
      if (digitsOnly.length < 6) {
        if (phoneInput) phoneInput.classList.add("is-invalid");
        if (errTelefon) errTelefon.textContent = "Molimo unesite ispravan broj telefona.";
        hasError = true;
      }

      if (hasError) {
        const firstInvalid = inquiryForm.querySelector(".is-invalid");
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const lines = [
        "Pozdrav BanketLux, šaljem upit za najam opreme:",
        "",
        "Ime i prezime: " + ime,
        "Telefon: " + tel
      ];

      if (datum) lines.push("Datum događaja: " + formatSerbianDate(datum));
      if (lokacija) lines.push("Mesto / lokacija: " + lokacija);
      lines.push("Odabrana oprema: " + (oprema || "Po dogovoru / savet za komplet"));
      if (napomena) lines.push("Napomena: " + napomena);

      lines.push("");
      lines.push("Molim za informaciju o dostupnosti i ponudu. Hvala!");

      latestPreparedMessage = lines.join("\n");
      const encoded = encodeURIComponent(latestPreparedMessage);

      if (messagePreview) messagePreview.textContent = latestPreparedMessage;
      if (whatsappBtn) whatsappBtn.href = "https://wa.me/" + PHONE_E164 + "?text=" + encoded;
      if (viberBtn) viberBtn.href = "viber://forward?text=" + encoded;
      if (copyBtnLabel) copyBtnLabel.textContent = "Kopiraj poruku";

      const showResultBox = function (badgeText, isSuccess, statusMessage) {
        if (resultBadge) {
          resultBadge.textContent = badgeText;
          resultBadge.classList.toggle("result-badge-success", Boolean(isSuccess));
        }
        if (resultStatus) {
          if (statusMessage) {
            resultStatus.textContent = statusMessage;
            resultStatus.hidden = false;
          } else {
            resultStatus.hidden = true;
          }
        }
        if (inquiryResult) {
          inquiryResult.hidden = false;
          inquiryResult.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      };

      const endpoint = WEB_INQUIRY_ENDPOINT.trim();
      if (endpoint.startsWith("https://")) {
        if (submitInquiryBtn) {
          submitInquiryBtn.disabled = true;
          submitInquiryBtn.textContent = "Slanje upita...";
        }

        // Content-Type: text/plain izbegava CORS preflight koji Google Apps Script ne podržava.
        fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            name: ime,
            phone: tel,
            eventDate: datum,
            location: lokacija,
            equipment: oprema,
            notes: napomena,
            website: honeypotInput ? honeypotInput.value : ""
          })
        })
          .then(function (resp) {
            if (!resp.ok) throw new Error("HTTP " + resp.status);
            return resp.json();
          })
          .then(function (data) {
            if (!data || data.ok !== true) {
              throw new Error((data && data.error) || "Greška pri slanju.");
            }
            showResultBox(
              "Upit je uspešno poslat",
              true,
              "Vaš upit je zabeležen u našem sistemu i javićemo vam se u najkraćem roku. Ako želite, poruku možete poslati i direktno na WhatsApp ili Viber:"
            );
            showToast("Upit je uspešno poslat!");
          })
          .catch(function () {
            showResultBox(
              "Pošaljite putem poruke",
              false,
              "Trenutno nije uspelo direktno slanje — pošaljite gotovu poruku jednim klikom na WhatsApp, Viber ili je kopirajte:"
            );
          })
          .finally(function () {
            if (submitInquiryBtn) {
              submitInquiryBtn.disabled = false;
              submitInquiryBtn.textContent = "Pošalji upit";
            }
          });
      } else {
        showResultBox(
          "Poruka je spremna",
          false,
          "Izaberite način slanja poruke (WhatsApp, Viber ili kopiranje):"
        );
      }
    });
  }

  if (copyMsgBtn) {
    copyMsgBtn.addEventListener("click", function () {
      if (!latestPreparedMessage) return;
      copyTextToClipboard(latestPreparedMessage)
        .then(function () {
          if (copyBtnLabel) copyBtnLabel.textContent = "Kopirano!";
          showToast("Poruka je kopirana u clipboard.");
          setTimeout(function () {
            if (copyBtnLabel) copyBtnLabel.textContent = "Kopiraj poruku";
          }, 2600);
        })
        .catch(function () {
          showToast("Označite tekst iznad i kopirajte ga ručno (Ctrl+C).");
        });
    });
  }

  if (viberBtn) {
    viberBtn.addEventListener("click", function () {
      if (latestPreparedMessage) {
        copyTextToClipboard(latestPreparedMessage).catch(function () {});
      }
    });
  }

  if (editInquiryBtn && inquiryResult) {
    editInquiryBtn.addEventListener("click", function () {
      inquiryResult.hidden = true;
      if (nameInput) nameInput.focus();
    });
  }

  /* ------------------------------------------------------------------------
     6. Suptilna scroll-reveal animacija i tekuća godina u footeru
     ------------------------------------------------------------------------ */
  const yearEl = document.getElementById("currentYear");
  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  const revealEls = Array.from(document.querySelectorAll(".reveal"));
  if ("IntersectionObserver" in window && revealEls.length) {
    const revealObserver = new IntersectionObserver(
      function (entries, observer) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -30px 0px" }
    );
    revealEls.forEach(function (el) {
      revealObserver.observe(el);
    });
  } else {
    revealEls.forEach(function (el) {
      el.classList.add("is-visible");
    });
  }
})();
