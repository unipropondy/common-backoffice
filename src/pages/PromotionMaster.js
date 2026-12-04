import { useState, useEffect, useRef } from "react";
import axios from "axios";
import "./PromotionMaster.css";
import { BASE_URL } from "../config/api";

function PromotionMaster() {
  const [entries, setEntries] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);

  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  const [filters, setFilters] = useState({});
  const [activeFilter, setActiveFilter] = useState(null);
  const [successMsg, setSuccessMsg] = useState("");
  const [loading, setLoading] = useState(false);

  const [imagePreview, setImagePreview] = useState("");
  const [selectedImageFile, setSelectedImageFile] = useState(null);
  const [clearImageFlag, setClearImageFlag] = useState(false);
  const [promoImageCache, setPromoImageCache] = useState({});
  const objectUrlRef = useRef(null);
  const fetchedImageIdsRef = useRef(new Set());

  const revokeCurrentObjectUrl = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      revokeCurrentObjectUrl();
    };
  }, []);

  const initialForm = {
    PromotionName: "",
    PromotionType: "Combo",
    Description: "",
    PromotionAmount: "",
    MinPurchaseAmount: "",
    DiscountValue: "",
    StartDate: new Date().toISOString().split("T")[0],
    EndDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    StartTime: "10:00:00",
    EndTime: "22:00:00",
    Status: true,
    PromotionImageUrl: "",
  };

  const [form, setForm] = useState(initialForm);

  useEffect(() => {
    fetchPromotions();
  }, []);

  const getAuthHeaders = () => {
    const selectedDb = localStorage.getItem("selected_db");
    return selectedDb ? { headers: { "X-Db-Name": selectedDb } } : {};
  };

  const [activeApiUrl, setActiveApiUrl] = useState(BASE_URL);

  const fetchPromotions = async () => {
    try {
      setLoading(true);
      // Attempt configured BASE_URL first
      let res;
      try {
        res = await axios.get(`${BASE_URL}/api/promotionmaster`, getAuthHeaders());
        setActiveApiUrl(BASE_URL);
      } catch (remoteErr) {
        // If remote returns 404 (not yet deployed) or network error, fallback to local backend port
        if (remoteErr.response?.status === 404 || remoteErr.code === "ERR_NETWORK" || !remoteErr.response) {
          try {
            res = await axios.get(`http://localhost:3000/api/promotionmaster`, getAuthHeaders());
            setActiveApiUrl("http://localhost:3000");
          } catch (local3000Err) {
            res = await axios.get(`http://localhost:5000/api/promotionmaster`, getAuthHeaders());
            setActiveApiUrl("http://localhost:5000");
          }
        } else {
          throw remoteErr;
        }
      }
      setEntries(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error("Failed to load promotions:", err);
      alert("Failed to load promotions data from backend: " + (err.response?.data?.message || err.message));
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const openNewModal = () => {
    revokeCurrentObjectUrl();
    setForm(initialForm);
    setImagePreview("");
    setSelectedImageFile(null);
    setClearImageFlag(false);
    setEditingId(null);
    setShowModal(true);
  };

  const handleEdit = async (entry) => {
    setForm({
      PromotionName: entry.PromotionName || "",
      PromotionType: entry.PromotionType || "Combo",
      Description: entry.Description || "",
      PromotionAmount: entry.PromotionAmount !== null && entry.PromotionAmount !== undefined ? entry.PromotionAmount : "",
      MinPurchaseAmount: entry.MinPurchaseAmount !== null && entry.MinPurchaseAmount !== undefined ? entry.MinPurchaseAmount : "",
      DiscountValue: entry.DiscountValue !== null && entry.DiscountValue !== undefined ? entry.DiscountValue : "",
      StartDate: entry.StartDate ? entry.StartDate.substring(0, 10) : "",
      EndDate: entry.EndDate ? entry.EndDate.substring(0, 10) : "",
      StartTime: entry.StartTime || "10:00:00",
      EndTime: entry.EndTime || "22:00:00",
      Status: Boolean(entry.Status),
      PromotionImageUrl: entry.PromotionImageUrl || "",
    });

    revokeCurrentObjectUrl();
    setSelectedImageFile(null);
    setClearImageFlag(false);
    setImagePreview("");
    setEditingId(entry.PromotionId);
    setShowModal(true);

    if (entry.PromotionImageId) {
      if (promoImageCache[entry.PromotionImageId]) {
        setImagePreview(promoImageCache[entry.PromotionImageId]);
        return;
      }
      try {
        const imgRes = await axios.get(
          `${activeApiUrl}/api/promotionmaster/image/${entry.PromotionId}`,
          getAuthHeaders()
        );
        if (imgRes.data?.ImageData) {
          setPromoImageCache((prev) => ({
            ...prev,
            [entry.PromotionImageId]: imgRes.data.ImageData
          }));
          setImagePreview(imgRes.data.ImageData);
          return;
        }
      } catch (err) {
        console.error("Failed to fetch promotion image:", err);
      }
    }

    if (entry.PromotionImageUrl) {
      const fullImgUrl = entry.PromotionImageUrl.startsWith("http") || entry.PromotionImageUrl.startsWith("data:")
        ? entry.PromotionImageUrl
        : `${activeApiUrl}${entry.PromotionImageUrl}`;
      setImagePreview(fullImgUrl);
    }
  };

  const handleImageFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    revokeCurrentObjectUrl();
    const blobUrl = URL.createObjectURL(file);
    objectUrlRef.current = blobUrl;

    setSelectedImageFile(file);
    setClearImageFlag(false);
    setImagePreview(blobUrl);
  };

  const handleRemoveImage = () => {
    revokeCurrentObjectUrl();
    setSelectedImageFile(null);
    setImagePreview("");
    setClearImageFlag(true);
    setForm((prev) => ({
      ...prev,
      PromotionImageUrl: ""
    }));
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Are you sure you want to delete this promotion?")) return;

    try {
      setLoading(true);
      await axios.delete(`${activeApiUrl}/api/promotionmaster/${id}`, getAuthHeaders());
      setSuccessMsg("Promotion deleted successfully");
      setTimeout(() => setSuccessMsg(""), 3000);
      fetchPromotions();
    } catch (err) {
      console.error("Delete failed:", err);
      alert(err.response?.data?.message || "Delete failed");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleStatus = async (entry) => {
    try {
      const newStatus = !entry.Status;
      await axios.patch(`${activeApiUrl}/api/promotionmaster/${entry.PromotionId}/status`, {
        Status: newStatus,
      }, getAuthHeaders());
      setEntries((prev) =>
        prev.map((item) =>
          item.PromotionId === entry.PromotionId ? { ...item, Status: newStatus } : item
        )
      );
    } catch (err) {
      console.error("Status update failed:", err);
      alert("Failed to update status");
      fetchPromotions();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!form.PromotionName.trim()) {
      alert("Promotion Name is required ❗");
      return;
    }
    if (!form.PromotionType.trim()) {
      alert("Promotion Type is required ❗");
      return;
    }
    if (!form.StartDate || !form.EndDate) {
      alert("Start Date and End Date are required ❗");
      return;
    }

    try {
      setLoading(true);

      const formData = new FormData();
      formData.append("PromotionName", form.PromotionName.trim());
      formData.append("PromotionType", form.PromotionType.trim());
      if (form.Description) formData.append("Description", form.Description.trim());
      if (form.PromotionAmount !== "") formData.append("PromotionAmount", parseFloat(form.PromotionAmount));
      if (form.MinPurchaseAmount !== "") formData.append("MinPurchaseAmount", parseFloat(form.MinPurchaseAmount));
      if (form.DiscountValue !== "") formData.append("DiscountValue", parseFloat(form.DiscountValue));
      formData.append("StartDate", form.StartDate);
      formData.append("EndDate", form.EndDate);
      if (form.StartTime) formData.append("StartTime", form.StartTime);
      if (form.EndTime) formData.append("EndTime", form.EndTime);
      formData.append("Status", form.Status ? 1 : 0);
      if (form.PromotionImageUrl) formData.append("PromotionImageUrl", form.PromotionImageUrl.trim());
      if (selectedImageFile) {
        formData.append("image", selectedImageFile);
      } else if (clearImageFlag) {
        formData.append("clearImage", "true");
      }

      if (editingId) {
        await axios.put(`${activeApiUrl}/api/promotionmaster/${editingId}`, formData, getAuthHeaders());
        setSuccessMsg("Updated Successfully");
      } else {
        await axios.post(`${activeApiUrl}/api/promotionmaster`, formData, getAuthHeaders());
        setSuccessMsg("Saved Successfully");
      }

      setTimeout(() => {
        setSuccessMsg("");
      }, 3000);

      revokeCurrentObjectUrl();
      setSelectedImageFile(null);
      setClearImageFlag(false);
      setImagePreview("");
      setShowModal(false);
      fetchPromotions();
    } catch (err) {
      console.error("Save failed:", err);
      alert(err.response?.data?.message || "Save failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const missing = entries.filter(
      (row) =>
        row.PromotionImageId &&
        !promoImageCache[row.PromotionImageId] &&
        !fetchedImageIdsRef.current.has(row.PromotionImageId)
    );
    if (missing.length === 0) return;

    missing.forEach((row) => {
      const imageId = row.PromotionImageId;
      fetchedImageIdsRef.current.add(imageId);
      axios
        .get(`${activeApiUrl}/api/promotionmaster/image/${row.PromotionId}`, getAuthHeaders())
        .then((res) => {
          if (res.data?.ImageData) {
            setPromoImageCache((prev) => ({ ...prev, [imageId]: res.data.ImageData }));
          }
        })
        .catch(() => {
          // Remove from in-flight/fetched tracking so a later refresh can retry without an infinite loop
          fetchedImageIdsRef.current.delete(imageId);
        });
    });
  }, [entries, activeApiUrl, promoImageCache]);

  const filteredData = entries.filter((row) => {
    return Object.keys(filters).every((key) => {
      if (!filters[key]) return true;
      const value = row[key];
      return String(value ?? "").toLowerCase().includes(filters[key].toLowerCase());
    });
  });

  const totalRows = filteredData.length;
  const totalPages = rowsPerPage === "ALL" ? 1 : Math.ceil(totalRows / rowsPerPage) || 1;
  const startIndex = rowsPerPage === "ALL" ? 0 : (currentPage - 1) * rowsPerPage;
  const paginatedData = rowsPerPage === "ALL" ? filteredData : filteredData.slice(startIndex, startIndex + rowsPerPage);

  const showingFrom = totalRows === 0 ? 0 : startIndex + 1;
  const showingTo = rowsPerPage === "ALL" ? totalRows : Math.min(startIndex + rowsPerPage, totalRows);

  return (
    <div className="promotion_master_container">
      {successMsg && <div className="success-popup">{successMsg}</div>}

      <div className="promotion_master_header">
        <h2 className="promotion_master_title">Promotion Master</h2>

        <div className="promotion_master_controls">
          <button className="promotion_master_new_btn" onClick={openNewModal}>
            New
          </button>

          <select
            value={rowsPerPage}
            onChange={(e) => {
              const val = e.target.value === "ALL" ? "ALL" : Number(e.target.value);
              setRowsPerPage(val);
              setCurrentPage(1);
            }}
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value="ALL">ALL</option>
          </select>
        </div>
      </div>

      {showModal && (
        <div className="promotion_master_modal_overlay" onClick={() => setShowModal(false)}>
          <div className="promotion_master_modal_box" onClick={(e) => e.stopPropagation()}>
            <div className="promotion_master_modal_header">
              <h3>{editingId ? "Edit Promotion" : "New Promotion"}</h3>
              <button
                type="button"
                className="promotion_master_modal_close"
                onClick={() => setShowModal(false)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="promotion_form_grid">
                <div className="promotion_field">
                  <label>
                    Promotion Name <span className="required">*</span>
                  </label>
                  <input
                    type="text"
                    name="PromotionName"
                    value={form.PromotionName}
                    onChange={handleChange}
                    placeholder="e.g. Weekend Combo"
                    required
                  />
                </div>

                <div className="promotion_field">
                  <label>
                    Promotion Type <span className="required">*</span>
                  </label>
                  <select
                    name="PromotionType"
                    value={form.PromotionType}
                    onChange={handleChange}
                    required
                  >
                    <option value="Combo">Combo</option>
                    <option value="BOGO">BOGO</option>
                    <option value="Discount">Discount</option>
                    <option value="Flat">Flat Off</option>
                    <option value="Percentage">Percentage</option>
                  </select>
                </div>

                <div className="promotion_field full-width">
                  <label>Description</label>
                  <textarea
                    name="Description"
                    rows={2}
                    value={form.Description}
                    onChange={handleChange}
                    placeholder="Brief description of the promotion"
                  />
                </div>

                <div className="promotion_field">
                  <label>Promotion Amount ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    name="PromotionAmount"
                    value={form.PromotionAmount}
                    onChange={handleChange}
                    placeholder="0.00"
                  />
                </div>

                <div className="promotion_field">
                  <label>Min Purchase Amount ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    name="MinPurchaseAmount"
                    value={form.MinPurchaseAmount}
                    onChange={handleChange}
                    placeholder="0.00"
                  />
                </div>

                <div className="promotion_field">
                  <label>Discount Value</label>
                  <input
                    type="number"
                    step="0.01"
                    name="DiscountValue"
                    value={form.DiscountValue}
                    onChange={handleChange}
                    placeholder="0.00"
                  />
                </div>

                <div className="promo_image_upload_container">
                  <label className="section-label">PROMO IMAGE</label>
                  <div className="promo_image_paste_card">
                    {imagePreview ? (
                      <>
                        <img
                          src={imagePreview}
                          alt="Promo Preview"
                          className="promo_preview_image"
                        />
                        <div className="promo_image_btn_row">
                          <label className="promo_choose_file_btn">
                            📁 CHOOSE IMAGE
                            <input
                              type="file"
                              accept="image/*"
                              hidden
                              onChange={handleImageFileChange}
                            />
                          </label>
                          <button
                            type="button"
                            className="promo_delete_file_btn"
                            onClick={handleRemoveImage}
                          >
                            🗑️ Delete
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="promo_image_btn_row">
                        <label className="promo_choose_file_btn">
                          📁 CHOOSE IMAGE
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={handleImageFileChange}
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>

                <div className="promotion_field">
                  <label>
                    Start Date <span className="required">*</span>
                  </label>
                  <input
                    type="date"
                    name="StartDate"
                    value={form.StartDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="promotion_field">
                  <label>
                    End Date <span className="required">*</span>
                  </label>
                  <input
                    type="date"
                    name="EndDate"
                    value={form.EndDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="promotion_field">
                  <label>Start Time</label>
                  <input
                    type="time"
                    name="StartTime"
                    value={form.StartTime}
                    onChange={handleChange}
                  />
                </div>

                <div className="promotion_field">
                  <label>End Time</label>
                  <input
                    type="time"
                    name="EndTime"
                    value={form.EndTime}
                    onChange={handleChange}
                  />
                </div>

                <div className="promotion_field_checkbox full-width">
                  <input
                    type="checkbox"
                    id="status_cb"
                    name="Status"
                    checked={form.Status}
                    onChange={handleChange}
                  />
                  <label htmlFor="status_cb">Active</label>
                </div>
              </div>

              <div className="promotion_modal_footer">
                <button type="submit" className="promotion_save_btn" disabled={loading}>
                  {loading ? "Saving..." : editingId ? "Update" : "Save"}
                </button>
                <button
                  type="button"
                  className="promotion_cancel_btn"
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="promotion_master_table_wrapper">
        <table className="promotion_master_table">
          <thead>
            <tr>
              <th onClick={() => setActiveFilter(activeFilter === "PromotionId" ? null : "PromotionId")}>
                ID
                {activeFilter === "PromotionId" && (
                  <input
                    className="th-filter-input"
                    type="text"
                    onClick={(e) => e.stopPropagation()}
                    value={filters.PromotionId || ""}
                    onChange={(e) => setFilters({ ...filters, PromotionId: e.target.value })}
                  />
                )}
              </th>

              <th style={{ textAlign: "center", width: "60px" }}>IMAGE</th>
              <th onClick={() => setActiveFilter(activeFilter === "PromotionName" ? null : "PromotionName")}>
                PROMOTION NAME
                {activeFilter === "PromotionName" && (
                  <input
                    className="th-filter-input"
                    type="text"
                    onClick={(e) => e.stopPropagation()}
                    value={filters.PromotionName || ""}
                    onChange={(e) => setFilters({ ...filters, PromotionName: e.target.value })}
                  />
                )}
              </th>

              <th onClick={() => setActiveFilter(activeFilter === "PromotionType" ? null : "PromotionType")}>
                TYPE
                {activeFilter === "PromotionType" && (
                  <input
                    className="th-filter-input"
                    type="text"
                    onClick={(e) => e.stopPropagation()}
                    value={filters.PromotionType || ""}
                    onChange={(e) => setFilters({ ...filters, PromotionType: e.target.value })}
                  />
                )}
              </th>

              <th>DESCRIPTION</th>

              <th onClick={() => setActiveFilter(activeFilter === "PromotionAmount" ? null : "PromotionAmount")}>
                AMOUNT
                {activeFilter === "PromotionAmount" && (
                  <input
                    className="th-filter-input"
                    type="text"
                    onClick={(e) => e.stopPropagation()}
                    value={filters.PromotionAmount || ""}
                    onChange={(e) => setFilters({ ...filters, PromotionAmount: e.target.value })}
                  />
                )}
              </th>

              <th>START DATE</th>
              <th>END DATE</th>
              <th>TIME</th>

              <th style={{ textAlign: "center", width: "70px" }}>STATUS</th>
              <th style={{ textAlign: "center", width: "160px" }}>ACTIONS</th>
            </tr>
          </thead>

          <tbody>
            {loading ? (
              <tr>
                <td colSpan="10" style={{ textAlign: "center", padding: "30px" }}>
                  <div className="spinner"></div>
                </td>
              </tr>
            ) : paginatedData.length === 0 ? (
              <tr>
                <td colSpan="10" style={{ textAlign: "center", padding: "20px" }}>
                  No Promotions Found
                </td>
              </tr>
            ) : (
              paginatedData.map((row) => (
                <tr key={row.PromotionId}>
                  <td style={{ fontWeight: "600" }}>{row.PromotionId}</td>
                  <td style={{ textAlign: "center" }}>
                    {(() => {
                      const cachedDbImg = row.PromotionImageId ? promoImageCache[row.PromotionImageId] : null;
                      const fallbackUrl = row.PromotionImageUrl
                        ? (row.PromotionImageUrl.startsWith("http") || row.PromotionImageUrl.startsWith("data:")
                            ? row.PromotionImageUrl
                            : `${activeApiUrl}${row.PromotionImageUrl}`)
                        : null;
                      const imgSrc = cachedDbImg || fallbackUrl;

                      return imgSrc ? (
                        <img
                          src={imgSrc}
                          alt="Promo"
                          style={{
                            width: "36px",
                            height: "36px",
                            objectFit: "cover",
                            borderRadius: "6px",
                            border: "1px solid #e2e8f0"
                          }}
                        />
                      ) : (
                        <span style={{ fontSize: "11px", color: "#bbb" }}>No img</span>
                      );
                    })()}
                  </td>
                  <td style={{ fontWeight: "600", color: "#1e1e1e" }}>{row.PromotionName}</td>
                  <td>
                    <span
                      style={{
                        background: "#fff1e6",
                        color: "#ff6a00",
                        padding: "3px 8px",
                        borderRadius: "12px",
                        fontWeight: "600",
                        fontSize: "12px",
                        border: "1px solid #ffd8bf",
                      }}
                    >
                      {row.PromotionType}
                    </span>
                  </td>
                  <td style={{ maxWidth: "250px", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {row.Description || "-"}
                  </td>
                  <td style={{ fontWeight: "600" }}>
                    {row.PromotionAmount !== null && row.PromotionAmount !== undefined
                      ? `$${Number(row.PromotionAmount).toFixed(2)}`
                      : "-"}
                  </td>
                  <td>{row.StartDate || "-"}</td>
                  <td>{row.EndDate || "-"}</td>
                  <td style={{ fontSize: "12px", color: "#666" }}>
                    {row.StartTime ? `${row.StartTime.substring(0, 5)} - ${row.EndTime ? row.EndTime.substring(0, 5) : ""}` : "-"}
                  </td>
                  <td style={{ textAlign: "center" }}>
                    <input
                      type="checkbox"
                      checked={Boolean(row.Status)}
                      onChange={() => handleToggleStatus(row)}
                    />
                  </td>
                  <td style={{ textAlign: "center" }}>
                    <div style={{ display: "flex", gap: "8px", justifyContent: "center" }}>
                      <button
                        className="promotion_master_action_btn"
                        onClick={() => handleEdit(row)}
                      >
                        Edit
                      </button>
                      <button
                        className="promotion_master_del_btn"
                        onClick={() => handleDelete(row.PromotionId)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="promotion_pagination">
        <button
          onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
          disabled={currentPage === 1}
        >
          Prev
        </button>
        <span>
          Page {showingFrom}–{showingTo} of {totalRows}
        </span>
        <button
          onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
          disabled={currentPage === totalPages || totalPages === 0}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export default PromotionMaster;
