  function sendLocationToServer(code, lat, lng) {
    fetch('/api/track/' + encodeURIComponent(code) + '/address', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: 'Ubicacion del cliente (GPS)',
        lat: lat,
        lng: lng
      })
    }).then(function(res) {
      if (res.ok) {
        confirmLat = lat;
        confirmLng = lng;
        showToast('📍 Ubicacion enviada al repartidor', 'success');
        // Mostrar confirmación visual
        var hint = document.getElementById('map-hint');
        if (hint) {
          hint.textContent = '✅ Tu ubicacion fue enviada. El repartidor sabe donde estas.';
          hint.className = 'map-hint success';
          hint.classList.remove('hidden');
        }
        // Actualizar marcador en el mapa
        if (map) {
          if (dropoffMarker) map.removeLayer(dropoffMarker);
          dropoffMarker = L.marker([lat, lng], { icon: pinIcon('dropoff', '🔴') })
            .bindPopup('🔴 Tu ubicacion').addTo(map);
          map.setView([lat, lng], 15);
        }
        dropoffLat = lat;
        dropoffLng = lng;
        // Ocultar el box de confirmar direccion
        var box = document.getElementById('confirm-address-box');
        if (box) box.classList.add('hidden');
      }
    }).catch(function() {
      showToast('Error al enviar ubicacion', 'error');
    });
  }

  init();
})();
