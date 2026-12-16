if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js').then(function (registration) {
      // Mantiene la app al día sin cerrar: al volver a ella y cada 30 minutos.
      var refresh = function () {
        registration.update().catch(function () {});
      };
      refresh();
      setInterval(refresh, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) refresh();
      });
    }).catch(function () {});
  });
}
